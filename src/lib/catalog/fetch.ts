import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export const BOT_NAME = "SolarOptimizerPreisbot";
const userAgent = () =>
  `Mozilla/5.0 (compatible; ${BOT_NAME}/1.0; +${(process.env.APP_URL ?? "https://solar-optimizer-production.up.railway.app").replace(/\/$/, "")}/preisbot)`;

const MAX_BYTES = 4_000_000;
const TIMEOUT_MS = 15_000;

export class FetchBlocked extends Error {}

/** Private, lokale und reservierte Adressen; der Bot ruft nur öffentliche Server auf. */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  const v6 = ip.toLowerCase();
  if (v6 === "::" || v6 === "::1") return true;
  const mapped = v6.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateAddress(mapped[1]);
  return /^(fc|fd|fe[89ab]|ff)/.test(v6) || v6.startsWith("64:ff9b:") || v6.startsWith("2001:db8");
}

/** Prüft Schema, Port und Zieladresse einer URL. */
export async function assertPublicUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new FetchBlocked("Ungültige URL");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new FetchBlocked("Nur http und https sind erlaubt");
  if (url.username || url.password) throw new FetchBlocked("URLs mit Zugangsdaten sind nicht erlaubt");
  if (url.port && url.port !== "443" && url.port !== "80") throw new FetchBlocked("Nur die Standardports 80 und 443 sind erlaubt");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) {
    throw new FetchBlocked("Interne Adressen sind nicht erlaubt");
  }
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new FetchBlocked("Server nicht gefunden");
  if (addrs.some((a) => isPrivateAddress(a.address))) throw new FetchBlocked("Interne Adressen sind nicht erlaubt");
  return url;
}

async function readLimited(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      break;
    }
    chunks.push(value);
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(Buffer.concat(chunks));
}

/** GET mit Zeitlimit, Größenlimit und Prüfung jeder Weiterleitung. */
export async function botFetch(raw: string, accept = "text/html,application/xhtml+xml"): Promise<{ status: number; url: string; text: string }> {
  let url = await assertPublicUrl(raw);
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "user-agent": userAgent(), accept, "accept-language": "de-DE,de;q=0.9" },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = await assertPublicUrl(new URL(res.headers.get("location")!, url).toString());
      continue;
    }
    return { status: res.status, url: url.toString(), text: res.ok ? await readLimited(res) : "" };
  }
  throw new FetchBlocked("Zu viele Weiterleitungen");
}

// ---------- robots.txt ----------

interface RobotsRules {
  allow: string[];
  disallow: string[];
  delaySec: number | null;
}

/** Regeln für unseren Bot aus einer robots.txt; eigene Gruppe vor der Gruppe für alle. */
export function parseRobots(text: string, agent = BOT_NAME): RobotsRules {
  const groups: { agents: string[]; rules: RobotsRules }[] = [];
  let current: { agents: string[]; rules: RobotsRules } | null = null;
  let lastWasAgent = false;
  for (const line of text.split(/\r?\n/)) {
    const clean = line.replace(/#.*$/, "").trim();
    const m = clean.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: { allow: [], disallow: [], delaySec: null } };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (key === "allow" && value) current.rules.allow.push(value);
    else if (key === "disallow" && value) current.rules.disallow.push(value);
    else if (key === "crawl-delay" && Number.isFinite(Number(value))) current.rules.delaySec = Number(value);
  }
  const own = groups.filter((g) => g.agents.some((a) => a !== "*" && agent.toLowerCase().includes(a)));
  const pick = own.length ? own : groups.filter((g) => g.agents.includes("*"));
  return {
    allow: pick.flatMap((g) => g.rules.allow),
    disallow: pick.flatMap((g) => g.rules.disallow),
    delaySec: pick.map((g) => g.rules.delaySec).find((d) => d !== null) ?? null,
  };
}

function ruleMatches(rule: string, path: string): number {
  const anchored = rule.endsWith("$");
  const body = anchored ? rule.slice(0, -1) : rule;
  const re = new RegExp("^" + body.split("*").map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + (anchored ? "$" : ""));
  return re.test(path) ? rule.length : -1;
}

/** Längste passende Regel gewinnt, bei Gleichstand Allow. */
export function robotsAllows(rules: RobotsRules, pathWithQuery: string): boolean {
  let best = -1;
  let allowed = true;
  for (const r of rules.allow) {
    const len = ruleMatches(r, pathWithQuery);
    if (len > best || (len === best && len >= 0)) {
      best = len;
      allowed = true;
    }
  }
  for (const r of rules.disallow) {
    const len = ruleMatches(r, pathWithQuery);
    if (len > best) {
      best = len;
      allowed = false;
    }
  }
  return allowed;
}

const robotsCache = new Map<string, { rules: RobotsRules; until: number }>();

export async function robotsFor(origin: string): Promise<RobotsRules> {
  const hit = robotsCache.get(origin);
  if (hit && hit.until > Date.now()) return hit.rules;
  let rules: RobotsRules = { allow: [], disallow: [], delaySec: null };
  try {
    const res = await botFetch(`${origin}/robots.txt`, "text/plain");
    if (res.status === 401 || res.status === 403) rules = { allow: [], disallow: ["/"], delaySec: null };
    else if (res.status === 200) rules = parseRobots(res.text);
  } catch {
    // Keine robots.txt erreichbar: wie fehlende Datei behandeln.
  }
  robotsCache.set(origin, { rules, until: Date.now() + 86_400_000 });
  return rules;
}

import { db } from "../db";
import { extractOffer } from "./extract";
import { botFetch, FetchBlocked, robotsAllows, robotsFor } from "./fetch";
import { bestPrice, CATEGORIES, type CatalogItem, type Category, type Offer, type Specs } from "./types";

interface ComponentRow {
  id: string;
  category: Category;
  manufacturer: string;
  model: string;
  specs: Specs;
  datasheet_url: string | null;
  price_ref: string | null;
  price_ref_date: Date | null;
  notes: string | null;
}

interface OfferRow {
  id: string;
  component_id: string;
  shop: string;
  url: string;
  price: string | null;
  currency: string | null;
  in_stock: boolean | null;
  status: Offer["status"];
  error: string | null;
  checked_at: Date | null;
}

const num = (v: string | null) => (v === null ? null : Number(v));

function toOffer(o: OfferRow): Offer {
  return {
    id: o.id,
    shop: o.shop,
    url: o.url,
    price: num(o.price),
    currency: o.currency,
    inStock: o.in_stock,
    status: o.status,
    error: o.error,
    checkedAt: o.checked_at?.toISOString() ?? null,
  };
}

export async function listCatalog(filter: { category?: Category; id?: string } = {}): Promise<CatalogItem[]> {
  const sql = db();
  const rows = await sql<ComponentRow[]>`
    select id, category, manufacturer, model, specs, datasheet_url, price_ref, price_ref_date, notes from components
    where true
    ${filter.category ? sql`and category = ${filter.category}` : sql``}
    ${filter.id ? sql`and id = ${filter.id}` : sql``}
    order by category, manufacturer, model`;
  if (!rows.length) return [];
  const offers = await sql<OfferRow[]>`
    select id, component_id, shop, url, price, currency, in_stock, status, error, checked_at from component_offers
    where component_id in ${sql(rows.map((r) => r.id))} order by price nulls last`;
  const byComponent = new Map<string, Offer[]>();
  for (const o of offers) {
    const list = byComponent.get(o.component_id) ?? [];
    list.push(toOffer(o));
    byComponent.set(o.component_id, list);
  }
  return rows.map((r) => {
    const item = {
      id: r.id,
      category: r.category,
      manufacturer: r.manufacturer,
      model: r.model,
      specs: r.specs ?? {},
      datasheetUrl: r.datasheet_url,
      priceRef: num(r.price_ref),
      priceRefDate: r.price_ref_date ? r.price_ref_date.toISOString().slice(0, 10) : null,
      notes: r.notes,
      offers: byComponent.get(r.id) ?? [],
      price: null,
    } satisfies CatalogItem;
    return { ...item, price: bestPrice(item) };
  });
}

export function isCategory(v: unknown): v is Category {
  return typeof v === "string" && (CATEGORIES as readonly string[]).includes(v);
}

export function isAdmin(email: string): boolean {
  const list = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(email.toLowerCase());
}

// ---------- Komponenten pflegen ----------

const SPEC_KEYS = new Set([
  "wp", "efficiencyPct", "cellType", "bifacial", "glassGlass", "lengthMm", "widthMm", "weightKg", "tempCoeffPmaxPctPerK", "nmotC",
  "firstYearDegradationPct", "annualDegradationPct", "productWarrantyYears", "performanceWarrantyYears", "performanceWarrantyEndPct",
  "acKw", "maxPvKw", "phases", "mppts", "maxEfficiencyPct", "euroEfficiencyPct", "hybrid", "backup", "batteryCompatible", "warrantyYears",
  "nominalKwh", "usableKwh", "maxChargeKw", "maxDischargeKw", "roundTripEffPct", "dodPct", "chemistry", "voltage", "modular", "cycles",
  "compatibleInverters", "ratedW", "ratedWindMs", "cutInMs", "rotorDiameterM", "axis", "powerCurve", "kind", "description", "unit",
]);

/** Nur bekannte Felder mit passenden Typen; Kennlinien als sortierte Zahlenpaare. */
export function cleanSpecs(input: unknown): Specs {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (!SPEC_KEYS.has(k)) continue;
    if (k === "powerCurve") {
      if (!Array.isArray(v)) continue;
      const pts = v
        .filter((p): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === "number" && Number.isFinite(x)))
        .map(([x, y]) => [x, Math.max(0, y)] as [number, number])
        .sort((a, b) => a[0] - b[0])
        .slice(0, 60);
      if (pts.length >= 2) out[k] = pts;
    } else if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    else if (typeof v === "boolean") out[k] = v;
    else if (typeof v === "string" && v.trim()) out[k] = v.trim().slice(0, 300);
  }
  return out as Specs;
}

export interface ComponentInput {
  category: Category;
  manufacturer: string;
  model: string;
  specs?: unknown;
  datasheetUrl?: string | null;
  priceRef?: number | null;
  priceRefDate?: string | null;
  notes?: string | null;
}

export function validComponent(input: unknown): ComponentInput | string {
  if (!input || typeof input !== "object") return "Angaben fehlen";
  const i = input as Record<string, unknown>;
  if (!isCategory(i.category)) return `Kategorie muss eine von ${CATEGORIES.join(", ")} sein`;
  const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const manufacturer = text(i.manufacturer, 80);
  const model = text(i.model, 120);
  if (!manufacturer || !model) return "Hersteller und Modell sind Pflicht";
  const datasheetUrl = text(i.datasheetUrl, 500);
  if (datasheetUrl && !/^https?:\/\//.test(datasheetUrl)) return "Datenblatt-Link muss mit http(s) beginnen";
  const priceRef = i.priceRef === null || i.priceRef === undefined ? null : Number(i.priceRef);
  if (priceRef !== null && !(priceRef > 0 && priceRef < 1_000_000)) return "Richtpreis ist ungültig";
  const date = text(i.priceRefDate, 10);
  return {
    category: i.category,
    manufacturer,
    model,
    specs: cleanSpecs(i.specs),
    datasheetUrl,
    priceRef,
    priceRefDate: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : priceRef ? new Date().toISOString().slice(0, 10) : null,
    notes: text(i.notes, 1000),
  };
}

export async function upsertComponent(c: ComponentInput, source: "seed" | "admin"): Promise<string> {
  const sql = db();
  const [row] = await sql<{ id: string }[]>`
    insert into components (category, manufacturer, model, specs, datasheet_url, price_ref, price_ref_date, notes, source)
    values (${c.category}, ${c.manufacturer}, ${c.model}, ${sql.json((c.specs ?? {}) as never)}, ${c.datasheetUrl ?? null},
            ${c.priceRef ?? null}, ${c.priceRefDate ?? null}, ${c.notes ?? null}, ${source})
    on conflict (category, manufacturer, model) do update set
      specs = excluded.specs, datasheet_url = excluded.datasheet_url, price_ref = excluded.price_ref,
      price_ref_date = excluded.price_ref_date, notes = excluded.notes, source = excluded.source, updated_at = now()
    ${source === "seed" ? sql`where components.source = 'seed'` : sql``}
    returning id`;
  if (row) return row.id;
  // Vom Admin gepflegte Einträge überschreibt die Grundausstattung nicht.
  const [existing] = await sql<{ id: string }[]>`
    select id from components where category = ${c.category} and manufacturer = ${c.manufacturer} and model = ${c.model}`;
  return existing.id;
}

/** Grundausstattung des Katalogs beim Start einspielen; Shop-Angebote nur ergänzen. */
export async function seedCatalog(entries: unknown[]): Promise<number> {
  let n = 0;
  for (const e of entries) {
    const c = validComponent(e);
    if (typeof c === "string") continue;
    const id = await upsertComponent(c, "seed");
    const offers = Array.isArray((e as { offers?: unknown }).offers) ? (e as { offers: { shop?: string; url?: string }[] }).offers : [];
    for (const o of offers) {
      if (typeof o?.url !== "string" || !/^https:\/\//.test(o.url)) continue;
      await db()`insert into component_offers (component_id, shop, url)
                 values (${id}, ${(o.shop ?? new URL(o.url).hostname).slice(0, 80)}, ${o.url}) on conflict (url) do nothing`;
    }
    n++;
  }
  return n;
}

// ---------- Preise lesen ----------

export interface CheckResult {
  status: Offer["status"];
  price: number | null;
  currency: string | null;
  inStock: boolean | null;
  error: string | null;
}

/** Liest eine Produktseite, wenn robots.txt es erlaubt. */
export async function checkUrl(url: string): Promise<CheckResult & { delaySec: number | null }> {
  try {
    const u = new URL(url);
    const rules = await robotsFor(u.origin);
    if (!robotsAllows(rules, u.pathname + u.search)) {
      return { status: "blocked", price: null, currency: null, inStock: null, error: "robots.txt untersagt das Abrufen", delaySec: rules.delaySec };
    }
    const res = await botFetch(url);
    if (res.status !== 200) return { status: "error", price: null, currency: null, inStock: null, error: `HTTP ${res.status}`, delaySec: rules.delaySec };
    const hit = extractOffer(res.text);
    if (!hit) return { status: "error", price: null, currency: null, inStock: null, error: "Kein maschinenlesbarer Preis auf der Seite", delaySec: rules.delaySec };
    return { status: "ok", price: Math.round(hit.price * 100) / 100, currency: hit.currency ?? "EUR", inStock: hit.inStock, error: null, delaySec: rules.delaySec };
  } catch (e) {
    const msg = e instanceof FetchBlocked ? e.message : e instanceof Error && e.name === "TimeoutError" ? "Zeitüberschreitung" : "Abruf fehlgeschlagen";
    return { status: e instanceof FetchBlocked ? "blocked" : "error", price: null, currency: null, inStock: null, error: msg, delaySec: null };
  }
}

export async function saveCheck(offerId: string, r: CheckResult): Promise<void> {
  const sql = db();
  await sql.begin(async (tx) => {
    const [prev] = await tx<{ price: string | null }[]>`select price from component_offers where id = ${offerId} for update`;
    if (r.status === "ok") {
      await tx`update component_offers set price = ${r.price}, currency = ${r.currency}, in_stock = ${r.inStock},
               status = 'ok', error = null, checked_at = now() where id = ${offerId}`;
      if (prev && num(prev.price) !== r.price) {
        await tx`insert into component_price_history (offer_id, price) values (${offerId}, ${r.price})`;
      }
    } else {
      // Fehler: letzten Preis behalten, aber nicht mehr als aktuell werten (Status).
      await tx`update component_offers set status = ${r.status}, error = ${r.error}, checked_at = now() where id = ${offerId}`;
    }
  });
}

export async function addOffer(componentId: string, url: string, shop: string | null): Promise<{ id: string; check: CheckResult }> {
  const u = new URL(url);
  const name = shop?.trim().slice(0, 80) || u.hostname.replace(/^www\./, "");
  const [row] = await db()<{ id: string }[]>`
    insert into component_offers (component_id, shop, url) values (${componentId}, ${name}, ${u.toString()})
    on conflict (url) do update set shop = excluded.shop returning id`;
  const check = await checkUrl(u.toString());
  await saveCheck(row.id, check);
  return { id: row.id, check };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let running: Promise<RefreshReport> | null = null;

export interface RefreshReport {
  checked: number;
  ok: number;
  failed: number;
  blocked: number;
}

/**
 * Liest fällige Angebote neu ein. Je Shop nacheinander mit Pause (mindestens 3 s oder Crawl-delay),
 * verschiedene Shops parallel. Läuft höchstens einmal gleichzeitig.
 */
export function refreshOffers(opts: { maxAgeHours?: number; limit?: number; componentId?: string } = {}): Promise<RefreshReport> {
  if (running) return running;
  running = (async () => {
    const maxAge = opts.maxAgeHours ?? 20;
    const sql = db();
    const due = await sql<{ id: string; url: string }[]>`
      select id, url from component_offers
      where (checked_at is null or checked_at < now() - make_interval(hours => ${maxAge}))
      ${opts.componentId ? sql`and component_id = ${opts.componentId}` : sql``}
      order by checked_at nulls first limit ${opts.limit ?? 300}`;
    const byHost = new Map<string, { id: string; url: string }[]>();
    for (const o of due) {
      const host = new URL(o.url).host;
      byHost.set(host, [...(byHost.get(host) ?? []), o]);
    }
    const report: RefreshReport = { checked: 0, ok: 0, failed: 0, blocked: 0 };
    await Promise.all(
      [...byHost.values()].map(async (list) => {
        for (const [i, o] of list.entries()) {
          const r = await checkUrl(o.url);
          await saveCheck(o.id, r);
          report.checked++;
          if (r.status === "ok") report.ok++;
          else if (r.status === "blocked") report.blocked++;
          else report.failed++;
          if (i < list.length - 1) await sleep(Math.min(60, Math.max(3, r.delaySec ?? 0)) * 1000);
        }
      }),
    );
    return report;
  })().finally(() => {
    running = null;
  });
  return running;
}

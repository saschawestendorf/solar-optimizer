"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "./ui";

export interface Billing {
  enabled: boolean;
  customer?: boolean;
  status?: string | null;
  lifetime?: boolean;
}

interface Price {
  amount: number | null;
  currency: string;
  interval: string | null;
  intervalCount: number;
  recurring: boolean;
}

interface TokenInfo {
  id: string;
  name: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? `Fehler ${res.status}`);
  return json;
}

const INTERVAL: Record<string, [string, string]> = {
  day: ["Tag", "Tage"],
  week: ["Woche", "Wochen"],
  month: ["Monat", "Monate"],
  year: ["Jahr", "Jahre"],
};

export function priceLabel(p: Price): string {
  if (p.amount === null) return "";
  const money = new Intl.NumberFormat("de-DE", { style: "currency", currency: p.currency.toUpperCase() }).format(p.amount / 100);
  if (!p.recurring || !p.interval) return `${money} einmalig`;
  const [one, many] = INTERVAL[p.interval] ?? [p.interval, p.interval];
  return p.intervalCount > 1 ? `${money} je ${p.intervalCount} ${many}` : `${money} je ${one}`;
}

const STATUS: Record<string, string> = {
  active: "aktiv",
  trialing: "Testphase",
  past_due: "Zahlung offen",
  canceled: "gekündigt",
  unpaid: "unbezahlt",
  incomplete: "unvollständig",
  incomplete_expired: "abgelaufen",
  paused: "pausiert",
};

/** Startet den Stripe-Checkout; die Seite wechselt zur Bezahlseite. */
export async function startCheckout(): Promise<void> {
  const r = await call<{ url: string }>("/api/billing/checkout", { method: "POST" });
  window.location.href = r.url;
}

export function AccountPanel({
  email,
  plan,
  billing,
  scenarioLimit,
  onClose,
}: {
  email: string;
  plan: string;
  billing: Billing;
  scenarioLimit: number | null;
  onClose: () => void;
}) {
  const [price, setPrice] = useState<Price | null>(null);
  const [tokens, setTokens] = useState<TokenInfo[]>([]);
  const [fresh, setFresh] = useState<string | null>(null);
  const [name, setName] = useState("Claude");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const mcpUrl = `${origin}/api/mcp`;

  const loadTokens = useCallback(async () => {
    try {
      setTokens((await call<{ tokens: TokenInfo[] }>("/api/tokens")).tokens);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Tokens nicht lesbar");
    }
  }, []);

  useEffect(() => {
    void loadTokens();
    if (billing.enabled) {
      call<{ enabled: boolean; price?: Price }>("/api/billing/config")
        .then((r) => setPrice(r.price ?? null))
        .catch(() => setPrice(null));
    }
  }, [billing.enabled, loadTokens]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Aktion fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  }

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setError("Kopieren nicht möglich. Bitte markieren und manuell kopieren.");
    }
  }

  const isPro = plan === "pro";
  const config = JSON.stringify(
    { mcpServers: { "solar-optimizer": { type: "http", url: mcpUrl, headers: { Authorization: `Bearer ${fresh ?? "<Token>"}` } } } },
    null,
    2,
  );
  const cli = `claude mcp add --transport http solar-optimizer ${mcpUrl} --header "Authorization: Bearer ${fresh ?? "<Token>"}"`;

  return (
    <div className="fixed inset-0 z-30 flex items-start justify-center overflow-auto bg-black/40 p-4 sm:py-10" onClick={onClose}>
      <div className="w-full max-w-xl space-y-5 rounded-xl border border-line bg-surface p-5" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Konto">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Konto</h2>
            <p className="text-sm text-muted">{email}</p>
          </div>
          <Button variant="ghost" onClick={onClose}>
            Schließen
          </Button>
        </div>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Tarif</h3>
          <p className="text-sm">
            {isPro ? "Pro" : "Kostenlos"}
            {scenarioLimit !== null && <span className="text-muted"> · bis {scenarioLimit} gespeicherte Szenarien</span>}
            {billing.lifetime && <span className="text-muted"> · dauerhaft freigeschaltet</span>}
            {!billing.lifetime && billing.status && <span className="text-muted"> · Abo {STATUS[billing.status] ?? billing.status}</span>}
          </p>
          {!isPro && billing.enabled && (
            <div className="rounded-lg border border-line bg-sunken p-3 text-sm">
              <p className="mb-2">Pro: bis 200 gespeicherte Szenarien{price ? ` für ${priceLabel(price)}` : ""}. Bezahlung über Stripe.</p>
              <Button variant="primary" disabled={busy} onClick={() => void run(startCheckout)}>
                Auf Pro wechseln
              </Button>
            </div>
          )}
          {!isPro && !billing.enabled && <p className="text-sm text-muted">Die Bezahlung ist noch nicht eingerichtet.</p>}
          {billing.enabled && billing.customer && !billing.lifetime && (
            <Button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const r = await call<{ url: string }>("/api/billing/portal", { method: "POST" });
                  window.location.href = r.url;
                })
              }
            >
              Abo und Rechnungen verwalten
            </Button>
          )}
        </section>

        <section className="space-y-3">
          <div>
            <h3 className="text-sm font-semibold">MCP-Zugang</h3>
            <p className="text-sm text-muted">
              Damit können Claude und andere KI-Assistenten Szenarien lesen, ändern, rechnen und optimieren. Jedes Token hat die Rechte dieses Kontos.
            </p>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <code className="min-w-0 flex-1 truncate rounded bg-sunken px-2 py-1">{mcpUrl}</code>
            <Button onClick={() => void copy(mcpUrl, "url")}>{copied === "url" ? "Kopiert" : "Kopieren"}</Button>
          </div>

          {fresh && (
            <div className="space-y-2 rounded-lg border border-accent p-3 text-sm">
              <p className="font-medium">Neues Token. Es wird nur jetzt angezeigt.</p>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded bg-sunken px-2 py-1">{fresh}</code>
                <Button onClick={() => void copy(fresh, "token")}>{copied === "token" ? "Kopiert" : "Kopieren"}</Button>
              </div>
              <p className="text-muted">Claude Code:</p>
              <div className="flex items-start gap-2">
                <pre className="min-w-0 flex-1 overflow-auto rounded bg-sunken p-2 text-xs">{cli}</pre>
                <Button onClick={() => void copy(cli, "cli")}>{copied === "cli" ? "Kopiert" : "Kopieren"}</Button>
              </div>
              <p className="text-muted">Konfigurationsdatei (z. B. .mcp.json):</p>
              <div className="flex items-start gap-2">
                <pre className="min-w-0 flex-1 overflow-auto rounded bg-sunken p-2 text-xs">{config}</pre>
                <Button onClick={() => void copy(config, "config")}>{copied === "config" ? "Kopiert" : "Kopieren"}</Button>
              </div>
            </div>
          )}

          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                const r = await call<{ token: string }>("/api/tokens", { method: "POST", body: JSON.stringify({ name }) });
                setFresh(r.token);
                await loadTokens();
              });
            }}
          >
            <label className="block min-w-0 flex-1 text-sm">
              <span className="mb-1 block text-muted">Name des Tokens</span>
              <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="h-9 w-full rounded-lg border border-line bg-surface px-2.5 outline-none focus:border-accent" />
            </label>
            <Button type="submit" variant="primary" disabled={busy}>
              Token erzeugen
            </Button>
          </form>

          <ul className="divide-y divide-line text-sm">
            {tokens.map((t) => (
              <li key={t.id} className="flex items-center gap-2 py-1.5">
                <span className="min-w-0 flex-1 truncate">
                  {t.name} <span className="text-muted">({t.prefix}…)</span>
                </span>
                <span className="text-xs text-muted">
                  {t.last_used_at ? `zuletzt ${new Date(t.last_used_at).toLocaleDateString("de-DE")}` : "nie benutzt"}
                </span>
                <button
                  type="button"
                  className="text-xs text-bad underline"
                  onClick={() =>
                    void run(async () => {
                      await call(`/api/tokens/${t.id}`, { method: "DELETE" });
                      await loadTokens();
                    })
                  }
                >
                  Widerrufen
                </button>
              </li>
            ))}
            {tokens.length === 0 && <li className="py-2 text-muted">Noch kein Token.</li>}
          </ul>
        </section>

        {error && <p className="text-sm text-bad">{error}</p>}
      </div>
    </div>
  );
}

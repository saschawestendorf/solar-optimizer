"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { defaultScenario, normalizeScenario } from "@/lib/sim/defaults";
import { evaluate, prepare, sizesOf } from "@/lib/sim/engine";
import type { OptimizeResult } from "@/lib/sim/optimize";
import type { Scenario, Sizes, Weather } from "@/lib/sim/types";
import { LoadTab, MoneyTab, SiteTab, SystemTab, type SetScenario, type WeatherState } from "./InputTabs";
import { OptimizeTab, type OptimizeState } from "./OptimizeTab";
import { CatalogTab } from "./CatalogTab";
import { AccountPanel, startCheckout, type Billing } from "./AccountPanel";
import { ResultTab } from "./ResultTab";
import { Button, Card, euro, fmt, pct } from "./ui";

const STORAGE_KEY = "solar-optimizer:scenario";
const TABS = [
  { id: "site", label: "Standort" },
  { id: "load", label: "Verbrauch" },
  { id: "system", label: "Anlage" },
  { id: "catalog", label: "Komponenten" },
  { id: "money", label: "Preise" },
  { id: "result", label: "Ergebnis" },
  { id: "optimize", label: "Optimierung" },
] as const;
type TabId = (typeof TABS)[number]["id"];

interface Account {
  user: { id: string; email: string; plan: string } | null;
  accounts: boolean;
  limits?: { scenarios: number } | null;
  billing?: Billing;
}
interface SavedScenario {
  id: string;
  name: string;
  updated_at: string;
}

class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new ApiError(json.error ?? `Fehler ${res.status}`, res.status);
  return json;
}

function AccountDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <form
        className="w-full max-w-sm space-y-3 rounded-xl border border-line bg-surface p-5"
        onClick={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await api(`/api/auth/${mode}`, { method: "POST", body: JSON.stringify({ email, password }) });
            onDone();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Anmeldung fehlgeschlagen");
          } finally {
            setBusy(false);
          }
        }}
      >
        <h2 className="text-base font-semibold">{mode === "login" ? "Anmelden" : "Konto anlegen"}</h2>
        <p className="text-sm text-muted">Mit einem Konto lassen sich Szenarien speichern und auf anderen Geräten öffnen.</p>
        <label className="block text-sm">
          <span className="mb-1 block text-muted">E-Mail-Adresse</span>
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-9 w-full rounded-lg border border-line bg-surface px-2.5 outline-none focus:border-accent" />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-muted">Passwort (mindestens 8 Zeichen)</span>
          <input
            type="password"
            required
            minLength={8}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-9 w-full rounded-lg border border-line bg-surface px-2.5 outline-none focus:border-accent"
          />
        </label>
        {error && <p className="text-sm text-bad">{error}</p>}
        <div className="flex items-center justify-between gap-2">
          <button type="button" className="text-sm underline" onClick={() => setMode(mode === "login" ? "register" : "login")}>
            {mode === "login" ? "Neues Konto anlegen" : "Ich habe schon ein Konto"}
          </button>
          <div className="flex gap-2">
            <Button onClick={onClose}>Abbrechen</Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {mode === "login" ? "Anmelden" : "Konto anlegen"}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}

export default function App() {
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [tab, setTab] = useState<TabId>("site");
  const [weather, setWeather] = useState<Weather | null>(null);
  const [weatherState, setWeatherState] = useState<WeatherState>({ status: "idle" });
  const [opt, setOpt] = useState<OptimizeState>({ running: false, progress: 0, result: null });
  const [account, setAccount] = useState<Account>({ user: null, accounts: false });
  const [saved, setSaved] = useState<SavedScenario[]>([]);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState(false);
  const [notice, setNotice] = useState<{ text: string; bad?: boolean; upgrade?: boolean } | null>(null);
  const [panel, setPanel] = useState(false);
  const worker = useRef<Worker | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  // Szenario aus dem Browser laden; erst danach rendern, damit Server und Browser übereinstimmen.
  useEffect(() => {
    let initial = defaultScenario();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) initial = normalizeScenario(JSON.parse(raw));
    } catch {
      // Unlesbarer Stand im Browser: mit Vorgaben starten.
    }
    setScenario(initial);
  }, []);

  useEffect(() => {
    if (!scenario) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(scenario));
      } catch {
        // Speicher im Browser nicht verfügbar: ohne Zwischenspeicher weiterarbeiten.
      }
    }, 400);
    return () => clearTimeout(t);
  }, [scenario]);

  const set: SetScenario = useCallback((fn) => {
    setScenario((prev) => {
      if (!prev) return prev;
      const next = structuredClone(prev);
      fn(next);
      return next;
    });
  }, []);

  const refreshAccount = useCallback(async () => {
    try {
      const me = await api<Account>("/api/auth/me");
      setAccount(me);
      if (me.user) setSaved((await api<{ scenarios: SavedScenario[] }>("/api/scenarios")).scenarios);
      else setSaved([]);
    } catch {
      setAccount({ user: null, accounts: false });
    }
  }, []);
  useEffect(() => {
    void refreshAccount();
  }, [refreshAccount]);

  // Rückkehr vom Stripe-Checkout: Hinweis zeigen und Tarif nachladen, sobald der Webhook verarbeitet ist.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get("checkout");
    if (!result) return;
    params.delete("checkout");
    const rest = params.toString();
    window.history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : ""));
    if (result === "success") {
      setNotice({ text: "Danke. Die Zahlung ist eingegangen, Pro wird in wenigen Sekunden freigeschaltet." });
      const timers = [2000, 6000, 15000].map((ms) => setTimeout(() => void refreshAccount(), ms));
      return () => timers.forEach(clearTimeout);
    }
    setNotice({ text: "Der Wechsel auf Pro wurde abgebrochen. Es wurde nichts berechnet." });
  }, [refreshAccount]);

  // Gespeicherte Wetterdaten zum Standort suchen.
  const lat = scenario?.site.lat;
  const lon = scenario?.site.lon;
  const year = scenario?.site.year;
  useEffect(() => {
    if (lat === undefined || lon === undefined || year === undefined) return;
    let cancelled = false;
    setWeather(null);
    setWeatherState({ status: "checking" });
    const t = setTimeout(async () => {
      try {
        const r = await api<{ weather: Weather | null }>(`/api/weather?lat=${lat}&lon=${lon}&year=${year}`);
        if (cancelled) return;
        setWeather(r.weather);
        setWeatherState({ status: r.weather ? "ready" : "missing" });
      } catch (e) {
        if (!cancelled) setWeatherState({ status: "error", error: e instanceof Error ? e.message : "Wetterdaten nicht erreichbar" });
      }
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [lat, lon, year]);

  const download = useCallback(async () => {
    if (lat === undefined) return;
    setWeatherState({ status: "loading" });
    try {
      const r = await api<{ weather: Weather }>("/api/weather", { method: "POST", body: JSON.stringify({ lat, lon, year }) });
      setWeather(r.weather);
      setWeatherState({ status: "ready" });
    } catch (e) {
      setWeatherState({ status: "error", error: e instanceof Error ? e.message : "Download fehlgeschlagen" });
    }
  }, [lat, lon, year]);

  const deferred = useDeferredValue(scenario);
  const prepared = useMemo(() => (deferred && weather ? prepare(deferred, weather) : null), [deferred, weather]);
  const result = useMemo(() => (deferred && prepared ? evaluate(prepared, deferred, sizesOf(deferred), true) : null), [deferred, prepared]);

  const runOptimizer = useCallback(() => {
    if (!scenario || !weather) return;
    worker.current?.terminate();
    const w = new Worker(new URL("../workers/optimizer.worker.ts", import.meta.url));
    worker.current = w;
    setOpt({ running: true, progress: 0, result: null });
    w.onmessage = (e: MessageEvent<{ type: string; done?: number; total?: number; result?: OptimizeResult; message?: string }>) => {
      const m = e.data;
      if (m.type === "progress") setOpt((o) => ({ ...o, progress: (m.done ?? 0) / Math.max(1, m.total ?? 1) }));
      else if (m.type === "done") {
        setOpt({ running: false, progress: 1, result: m.result ?? null });
        w.terminate();
      } else {
        setOpt({ running: false, progress: 0, result: null, error: m.message });
        w.terminate();
      }
    };
    w.onerror = () => setOpt({ running: false, progress: 0, result: null, error: "Optimierung fehlgeschlagen" });
    w.postMessage({ scenario, weather });
  }, [scenario, weather]);
  useEffect(() => () => worker.current?.terminate(), []);

  const applySizes = useCallback(
    (sizes: Sizes) =>
      set((d) => {
        d.pv.panels = sizes.panels;
        d.battery.kwh = sizes.batteryKwh;
        d.wind.count = sizes.windCount;
      }),
    [set],
  );

  if (!scenario) return <div className="p-8 text-sm text-muted">Lade …</div>;

  const say = (text: string, bad = false, upgrade = false) => {
    setNotice({ text, bad, upgrade });
    setTimeout(() => setNotice(null), upgrade ? 15000 : 5000);
  };

  async function save(asNew: boolean) {
    if (!scenario) return;
    try {
      if (savedId && !asNew) {
        await api(`/api/scenarios/${savedId}`, { method: "PUT", body: JSON.stringify(scenario) });
      } else {
        const r = await api<{ id: string }>("/api/scenarios", { method: "POST", body: JSON.stringify(scenario) });
        setSavedId(r.id);
      }
      await refreshAccount();
      say(`„${scenario.name}“ ist gespeichert.`);
    } catch (e) {
      const limitHit = e instanceof ApiError && e.status === 402;
      say(e instanceof Error ? e.message : "Speichern fehlgeschlagen", true, limitHit && Boolean(account.billing?.enabled) && account.user?.plan !== "pro");
    }
  }

  async function open(id: string) {
    try {
      const r = await api<{ scenario: unknown }>(`/api/scenarios/${id}`);
      setScenario(normalizeScenario(r.scenario));
      setSavedId(id);
      setOpt({ running: false, progress: 0, result: null });
    } catch (e) {
      say(e instanceof Error ? e.message : "Öffnen fehlgeschlagen", true);
    }
  }

  async function remove(id: string) {
    try {
      await api(`/api/scenarios/${id}`, { method: "DELETE" });
      if (savedId === id) setSavedId(null);
      await refreshAccount();
    } catch (e) {
      say(e instanceof Error ? e.message : "Löschen fehlgeschlagen", true);
    }
  }

  function exportFile() {
    if (!scenario) return;
    const blob = new Blob([JSON.stringify(scenario, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${scenario.name.replace(/[^\p{L}\p{N}_-]+/gu, "_") || "szenario"}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function importFile(file: File) {
    try {
      setScenario(normalizeScenario(JSON.parse(await file.text())));
      setSavedId(null);
      setOpt({ running: false, progress: 0, result: null });
      say(`„${file.name}“ wurde importiert.`);
    } catch {
      say("Die Datei ist kein gültiges Szenario.", true);
    }
  }

  const econ = result?.econ;
  return (
    <div className="mx-auto max-w-7xl px-3 pb-16 sm:px-5">
      <header className="flex flex-wrap items-center gap-3 py-4">
        <h1 className="text-lg font-semibold">Solar Optimizer</h1>
        <input
          aria-label="Name des Szenarios"
          className="h-9 min-w-40 flex-1 rounded-lg border border-line bg-surface px-2.5 text-sm outline-none focus:border-accent sm:max-w-xs"
          value={scenario.name}
          onChange={(e) => set((d) => void (d.name = e.target.value))}
        />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button onClick={exportFile}>Export</Button>
          <Button onClick={() => fileInput.current?.click()}>Import</Button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importFile(f);
              e.target.value = "";
            }}
          />
          <Button
            onClick={() => {
              setScenario(defaultScenario());
              setSavedId(null);
              setOpt({ running: false, progress: 0, result: null });
            }}
          >
            Zurücksetzen
          </Button>
          {account.accounts &&
            (account.user ? (
              <details className="relative">
                <summary className="inline-flex h-9 cursor-pointer list-none items-center rounded-lg border border-line bg-surface px-3 text-sm font-medium hover:bg-sunken">
                  Meine Szenarien ({saved.length})
                </summary>
                <div className="absolute right-0 z-20 mt-2 w-80 space-y-3 rounded-xl border border-line bg-surface p-3 shadow-lg">
                  <div className="text-xs text-muted">
                    {account.user.email} · Tarif {account.user.plan === "pro" ? "Pro" : "Kostenlos"}
                    {account.limits ? ` · ${saved.length} von ${account.limits.scenarios} Szenarien` : ""}
                  </div>
                  <div className="flex gap-2">
                    <Button variant="primary" onClick={() => void save(false)}>
                      {savedId ? "Speichern" : "Neu speichern"}
                    </Button>
                    {savedId && <Button onClick={() => void save(true)}>Als Kopie speichern</Button>}
                  </div>
                  <ul className="max-h-64 divide-y divide-line overflow-auto">
                    {saved.map((x) => (
                      <li key={x.id} className="flex items-center gap-2 py-1.5 text-sm">
                        <button type="button" className={`min-w-0 flex-1 truncate text-left ${x.id === savedId ? "font-semibold" : ""}`} onClick={() => void open(x.id)}>
                          {x.name}
                        </button>
                        <span className="text-xs text-muted">{new Date(x.updated_at).toLocaleDateString("de-DE")}</span>
                        <button type="button" className="text-xs text-bad underline" onClick={() => void remove(x.id)}>
                          Löschen
                        </button>
                      </li>
                    ))}
                    {saved.length === 0 && <li className="py-2 text-sm text-muted">Noch nichts gespeichert.</li>}
                  </ul>
                  <div className="flex gap-2">
                    <Button
                      onClick={() => {
                        document.querySelectorAll("header details[open]").forEach((d) => d.removeAttribute("open"));
                        setPanel(true);
                      }}
                    >
                      Konto, Tarif und MCP
                    </Button>
                    <Button
                      onClick={async () => {
                        await api("/api/auth/logout", { method: "POST" });
                        setSavedId(null);
                        await refreshAccount();
                      }}
                    >
                      Abmelden
                    </Button>
                  </div>
                </div>
              </details>
            ) : (
              <Button variant="primary" onClick={() => setDialog(true)}>
                Anmelden
              </Button>
            ))}
        </div>
      </header>

      {notice && (
        <div role="status" className={`mb-3 rounded-lg border border-line bg-surface px-3 py-2 text-sm ${notice.bad ? "text-bad" : ""}`}>
          {notice.text}
          {notice.upgrade && (
            <span className="ml-3 inline-block">
              <Button
                variant="primary"
                onClick={() => startCheckout().catch((e: unknown) => say(e instanceof Error ? e.message : "Bezahlung nicht erreichbar", true))}
              >
                Auf Pro wechseln
              </Button>
            </span>
          )}
        </div>
      )}

      <div className="sticky top-0 z-10 -mx-3 mb-4 border-b border-line bg-page/95 px-3 py-2 backdrop-blur sm:-mx-5 sm:px-5">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <nav className="flex flex-wrap gap-1" aria-label="Bereiche">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-current={tab === t.id ? "page" : undefined}
                onClick={() => {
                  setTab(t.id);
                  window.scrollTo({ top: 0 });
                }}
                className={`h-9 rounded-lg px-3 text-sm font-medium ${tab === t.id ? "bg-accent text-accent-ink" : "text-ink hover:bg-sunken"}`}
              >
                {t.label}
              </button>
            ))}
          </nav>
          <div className="tabular flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm">
            {econ && result ? (
              <>
                <span title={`Gesamtüberschuss nach ${scenario.life.horizon} Jahren geteilt durch die Investition`}>
                  <span className="text-muted">ROI {scenario.life.horizon} J. </span>
                  <span className="text-xl font-semibold">{pct(econ.roi)}</span>
                </span>
                <span title="Interner Zinsfuß: jährliche Verzinsung des eingesetzten Geldes">
                  <span className="text-muted">Rendite </span>
                  <span className="font-semibold">{pct(econ.irr, 1)}</span>
                  <span className="text-muted"> p. a.</span>
                </span>
                <span>
                  <span className="text-muted">Investition </span>
                  {euro(econ.capex.total)}
                </span>
                <span>
                  <span className="text-muted">Amortisation </span>
                  {econ.payback === null ? "–" : `${fmt(econ.payback, 1)} J.`}
                </span>
                <span>
                  <span className="text-muted">Autarkie </span>
                  {pct(result.first.autarky)}
                </span>
                <span>
                  <span className="text-muted">Eigenverbrauch </span>
                  {pct(result.first.selfConsumption)}
                </span>
              </>
            ) : (
              <span className="text-muted">Für die Berechnung fehlen noch die Wetterdaten.</span>
            )}
          </div>
        </div>
      </div>

      <main>
        {tab === "site" && <SiteTab s={scenario} set={set} weather={weather} prepared={prepared} state={weatherState} onDownload={() => void download()} />}
        {tab === "load" && <LoadTab s={scenario} set={set} prepared={prepared} />}
        {tab === "system" && <SystemTab s={scenario} set={set} prepared={prepared} />}
        {tab === "catalog" && <CatalogTab s={scenario} set={set} />}
        {tab === "money" && <MoneyTab s={scenario} set={set} />}
        {tab === "result" &&
          (result && prepared && deferred ? (
            <ResultTab s={deferred} prepared={prepared} result={result} />
          ) : (
            <Card title="Noch kein Ergebnis">
              <p className="mb-3 text-sm text-muted">Die Berechnung braucht ein Jahr Wetterdaten für den Standort.</p>
              <Button variant="primary" onClick={() => setTab("site")}>
                Zum Standort
              </Button>
            </Card>
          ))}
        {tab === "optimize" && <OptimizeTab s={scenario} set={set} state={opt} onRun={runOptimizer} onApply={applySizes} ready={Boolean(weather)} />}
      </main>

      {panel && account.user && (
        <AccountPanel
          email={account.user.email}
          plan={account.user.plan}
          billing={account.billing ?? { enabled: false }}
          scenarioLimit={account.limits?.scenarios ?? null}
          onClose={() => setPanel(false)}
        />
      )}

      {dialog && (
        <AccountDialog
          onClose={() => setDialog(false)}
          onDone={() => {
            setDialog(false);
            void refreshAccount();
          }}
        />
      )}
    </div>
  );
}

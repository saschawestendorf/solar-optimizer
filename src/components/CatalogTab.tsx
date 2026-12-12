"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { applyComponent, APPLICABLE } from "@/lib/catalog/apply";
import { CATEGORIES, CATEGORY_LABEL, unitPrice, type CatalogItem, type Category, type Offer, type Specs } from "@/lib/catalog/types";
import type { Scenario } from "@/lib/sim/types";
import type { SetScenario } from "./InputTabs";
import { Button, Card, fmt, NumberField, Select } from "./ui";

type Sort = "unit" | "price" | "power" | "name";

const date = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("de-DE") : "–");
const yesNo = (v: boolean | undefined) => (v === undefined ? "–" : v ? "ja" : "nein");
const MOUNTING_KEY = "solar-optimizer:mounting-per-panel";

/** Leistungskennzahl zum Sortieren je Kategorie. */
function power(i: CatalogItem): number {
  const s = i.specs;
  return s.wp ?? s.acKw ?? s.usableKwh ?? s.nominalKwh ?? s.ratedW ?? 0;
}

/** Spalten der Tabelle je Kategorie: Überschrift und Wert. */
const COLUMNS: Record<Category, { head: string; cell: (s: Specs) => string }[]> = {
  module: [
    { head: "Leistung", cell: (s) => (s.wp ? `${fmt(s.wp)} Wp` : "–") },
    { head: "Wirkungsgrad", cell: (s) => (s.efficiencyPct ? `${fmt(s.efficiencyPct, 1)} %` : "–") },
    { head: "Zelle", cell: (s) => [s.cellType, s.bifacial ? "bifazial" : null].filter(Boolean).join(", ") || "–" },
    { head: "Temp.-koeff.", cell: (s) => (s.tempCoeffPmaxPctPerK !== undefined ? `${fmt(s.tempCoeffPmaxPctPerK, 2)} %/K` : "–") },
  ],
  inverter: [
    { head: "AC-Leistung", cell: (s) => (s.acKw ? `${fmt(s.acKw, 1)} kW` : "–") },
    { head: "max. PV", cell: (s) => (s.maxPvKw ? `${fmt(s.maxPvKw, 1)} kWp` : "–") },
    { head: "Phasen / MPPT", cell: (s) => `${s.phases ?? "–"} / ${s.mppts ?? "–"}` },
    { head: "Hybrid", cell: (s) => yesNo(s.hybrid) },
    { head: "max. η", cell: (s) => (s.maxEfficiencyPct ? `${fmt(s.maxEfficiencyPct, 1)} %` : "–") },
  ],
  battery: [
    { head: "nutzbar", cell: (s) => (s.usableKwh ?? s.nominalKwh ? `${fmt(s.usableKwh ?? s.nominalKwh, 1)} kWh` : "–") },
    { head: "Leistung", cell: (s) => (s.maxDischargeKw ? `${fmt(s.maxDischargeKw, 1)} kW` : "–") },
    { head: "Typ", cell: (s) => [s.chemistry, s.voltage].filter(Boolean).join(", ") || "–" },
    { head: "Garantie", cell: (s) => (s.warrantyYears ? `${s.warrantyYears} Jahre` : "–") },
  ],
  wind: [
    { head: "Nennleistung", cell: (s) => (s.ratedW ? `${fmt(s.ratedW)} W` : "–") },
    { head: "bei Wind", cell: (s) => (s.ratedWindMs ? `${fmt(s.ratedWindMs, 1)} m/s` : "–") },
    { head: "Rotor", cell: (s) => (s.rotorDiameterM ? `${fmt(s.rotorDiameterM, 2)} m` : "–") },
    { head: "Kennlinie", cell: (s) => (s.powerCurve?.length ? "Hersteller" : "–") },
  ],
  other: [
    { head: "Art", cell: (s) => s.kind ?? "–" },
    { head: "Beschreibung", cell: (s) => s.description ?? "–" },
  ],
};

/** Beschriftung und Einheit aller Datenblattfelder für die Detailansicht. */
const SPEC_LABEL: Partial<Record<keyof Specs, [string, string?, number?]>> = {
  wp: ["Nennleistung", "Wp"],
  efficiencyPct: ["Modulwirkungsgrad", "%", 1],
  cellType: ["Zelltechnik"],
  bifacial: ["Bifazial"],
  glassGlass: ["Glas-Glas"],
  lengthMm: ["Länge", "mm"],
  widthMm: ["Breite", "mm"],
  weightKg: ["Gewicht", "kg", 1],
  tempCoeffPmaxPctPerK: ["Temperaturkoeffizient Pmax", "%/K", 2],
  nmotC: ["NMOT", "°C"],
  firstYearDegradationPct: ["Alterung 1. Jahr", "%", 1],
  annualDegradationPct: ["Alterung je Jahr danach", "%", 2],
  productWarrantyYears: ["Produktgarantie", "Jahre"],
  performanceWarrantyYears: ["Leistungsgarantie", "Jahre"],
  performanceWarrantyEndPct: ["Leistung am Garantieende", "%", 1],
  acKw: ["AC-Nennleistung", "kW", 1],
  maxPvKw: ["max. PV-Leistung", "kWp", 1],
  phases: ["Phasen"],
  mppts: ["MPP-Tracker"],
  maxEfficiencyPct: ["max. Wirkungsgrad", "%", 1],
  euroEfficiencyPct: ["Europ. Wirkungsgrad", "%", 1],
  hybrid: ["Hybrid (Speicheranschluss)"],
  backup: ["Notstrom"],
  batteryCompatible: ["Passende Speicher"],
  warrantyYears: ["Garantie", "Jahre"],
  nominalKwh: ["Nennkapazität", "kWh", 2],
  usableKwh: ["Nutzbare Kapazität", "kWh", 2],
  maxChargeKw: ["max. Ladeleistung", "kW", 1],
  maxDischargeKw: ["max. Entladeleistung", "kW", 1],
  roundTripEffPct: ["Wirkungsgrad Zyklus", "%", 1],
  dodPct: ["Entladetiefe", "%"],
  chemistry: ["Zellchemie"],
  voltage: ["Spannungsebene"],
  modular: ["Ausbau"],
  cycles: ["Zyklen"],
  compatibleInverters: ["Passende Wechselrichter"],
  ratedW: ["Nennleistung", "W"],
  ratedWindMs: ["Nennwind", "m/s", 1],
  cutInMs: ["Anlaufwind", "m/s", 1],
  rotorDiameterM: ["Rotordurchmesser", "m", 2],
  axis: ["Achse"],
  kind: ["Art"],
  description: ["Beschreibung"],
  unit: ["Einheit"],
};

function specValue(key: keyof Specs, v: unknown): string {
  const [, unit, digits] = SPEC_LABEL[key] ?? [];
  if (typeof v === "boolean") return v ? "ja" : "nein";
  if (typeof v === "number") return `${fmt(v, digits ?? (Number.isInteger(v) ? 0 : 2))}${unit ? ` ${unit}` : ""}`;
  return String(v);
}

function offerStatus(o: Offer): { text: string; tone: string } {
  if (o.status === "ok") return { text: o.inStock === false ? "nicht lieferbar" : "Preis gelesen", tone: o.inStock === false ? "text-muted" : "text-good" };
  if (o.status === "new") return { text: "noch nicht gelesen", tone: "text-muted" };
  if (o.status === "blocked") return { text: o.error ?? "gesperrt", tone: "text-muted" };
  return { text: o.error ?? "Fehler", tone: "text-bad" };
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? `Fehler ${res.status}`);
  return json;
}

export function CatalogTab({ s, set }: { s: Scenario; set: SetScenario }) {
  const [items, setItems] = useState<CatalogItem[] | null>(null);
  const [admin, setAdmin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<Category>("module");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("unit");
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await call<{ items: CatalogItem[]; admin: boolean }>("/api/catalog");
      setItems(res.items);
      setAdmin(res.admin);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Katalog nicht erreichbar");
    }
  }, []);
  useEffect(() => void load(), [load]);

  const counts = useMemo(() => {
    const c = Object.fromEntries(CATEGORIES.map((k) => [k, 0])) as Record<Category, number>;
    for (const i of items ?? []) c[i.category]++;
    return c;
  }, [items]);

  const rows = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const list = (items ?? []).filter(
      (i) => i.category === category && words.every((w) => `${i.manufacturer} ${i.model}`.toLowerCase().includes(w)),
    );
    const key = (i: CatalogItem) =>
      sort === "unit" ? (unitPrice(i, i.price?.value)?.value ?? Infinity) : sort === "price" ? (i.price?.value ?? Infinity) : sort === "power" ? -power(i) : 0;
    return list.sort((a, b) => key(a) - key(b) || `${a.manufacturer} ${a.model}`.localeCompare(`${b.manufacturer} ${b.model}`, "de"));
  }, [items, category, query, sort]);

  const cols = COLUMNS[category];
  const shopCount = (items ?? []).filter((i) => i.price?.source === "shop").length;

  return (
    <div className="space-y-4">
      <Card
        title="Komponentenkatalog"
        hint="Datenblattwerte und Preise gängiger Komponenten. Shop-Preise liest der Preisbot täglich von den verlinkten Produktseiten. „Richtwert“ heißt: Preis aus der Recherche, kein aktuelles Shop-Angebot. Preise wie im Shop angegeben, für PV-Komponenten meist mit 0 % Mehrwertsteuer, ohne Montage."
      >
        <div className="mb-3 flex flex-wrap gap-1" role="tablist" aria-label="Kategorie">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              role="tab"
              aria-selected={category === c}
              onClick={() => {
                setCategory(c);
                setOpen(null);
              }}
              className={`h-8 rounded-lg border px-3 text-sm ${category === c ? "border-accent bg-accent text-accent-ink" : "border-line hover:bg-sunken"}`}
            >
              {CATEGORY_LABEL[c]} <span className="tabular opacity-70">{counts[c]}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="block min-w-48 flex-1">
            <span className="mb-1 block text-sm text-muted">Suche</span>
            <input
              className="h-9 w-full rounded-lg border border-line bg-surface px-2.5 text-sm outline-none focus:border-accent"
              placeholder="Hersteller oder Modell"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="w-56">
            <Select<Sort>
              label="Sortierung"
              value={sort}
              onChange={setSort}
              options={[
                { value: "unit", label: "Preis je Leistung" },
                { value: "price", label: "Preis je Stück" },
                { value: "power", label: "Leistung, größte zuerst" },
                { value: "name", label: "Hersteller" },
              ]}
            />
          </div>
          {items && (
            <p className="pb-2 text-xs text-muted">
              {items.length} Komponenten, {shopCount} mit aktuellem Shop-Preis
            </p>
          )}
        </div>
      </Card>

      {error && <p className="rounded-lg border border-line bg-surface p-3 text-sm text-bad">{error}</p>}
      {!items && !error && <p className="text-sm text-muted">Lade Katalog …</p>}

      {items && (
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="border-b border-line text-left text-xs text-muted">
              <tr>
                <th className="px-3 py-2 font-medium">Hersteller und Modell</th>
                {cols.map((c) => (
                  <th key={c.head} className="px-3 py-2 font-medium">
                    {c.head}
                  </th>
                ))}
                <th className="px-3 py-2 text-right font-medium">Preis</th>
                <th className="px-3 py-2 text-right font-medium">je Leistung</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={cols.length + 3} className="px-3 py-6 text-center text-muted">
                    Keine Einträge{query ? " für diese Suche" : ""}.
                  </td>
                </tr>
              )}
              {rows.map((i) => {
                const up = unitPrice(i, i.price?.value);
                const isOpen = open === i.id;
                return (
                  <Fragment key={i.id}>
                    <tr
                      className={`cursor-pointer border-b border-line last:border-0 hover:bg-sunken ${isOpen ? "bg-sunken" : ""}`}
                      onClick={() => setOpen(isOpen ? null : i.id)}
                    >
                      <td className="px-3 py-2">
                        <button type="button" className="text-left" aria-expanded={isOpen}>
                          <span className="text-muted">{i.manufacturer}</span> <span className="font-medium">{i.model}</span>
                        </button>
                      </td>
                      {cols.map((c) => (
                        <td key={c.head} className={`tabular px-3 py-2 ${c.head === "Beschreibung" ? "max-w-md" : "whitespace-nowrap"}`}>
                          {c.cell(i.specs)}
                        </td>
                      ))}
                      <td className="tabular whitespace-nowrap px-3 py-2 text-right">
                        {i.price ? (
                          <>
                            <span className="font-medium">{fmt(i.price.value, i.price.value < 100 ? 2 : 0)} €</span>
                            <span className="block text-xs text-muted">{i.price.source === "shop" ? i.price.shop : "Richtwert"}</span>
                          </>
                        ) : (
                          "–"
                        )}
                      </td>
                      <td className="tabular whitespace-nowrap px-3 py-2 text-right">
                        {up ? `${fmt(up.value, up.unit === "€/Wp" ? 3 : 0)} ${up.unit}` : "–"}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="border-b border-line">
                        <td colSpan={cols.length + 3} className="bg-page px-3 py-4">
                          <Details item={i} s={s} set={set} admin={admin} reload={load} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Details({ item, s, set, admin, reload }: { item: CatalogItem; s: Scenario; set: SetScenario; admin: boolean; reload: () => Promise<void> }) {
  const [mounting, setMounting] = useState(100);
  const [applied, setApplied] = useState(false);
  useEffect(() => {
    const saved = Number(localStorage.getItem(MOUNTING_KEY));
    if (Number.isFinite(saved) && saved > 0) setMounting(saved);
  }, []);
  const preview = useMemo(() => (APPLICABLE.has(item.category) ? applyComponent(s, item, { mountingPerPanel: mounting }) : null), [s, item, mounting]);
  const specs = (Object.keys(SPEC_LABEL) as (keyof Specs)[]).filter((k) => item.specs[k] !== undefined).map((k) => [k, item.specs[k]] as [keyof Specs, unknown]);

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
      <div className="space-y-4">
        <div>
          <h3 className="mb-2 text-sm font-semibold">Datenblatt</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            {specs.map(([k, v]) => (
              <Fragment key={k}>
                <dt className="text-muted">{SPEC_LABEL[k]![0]}</dt>
                <dd className="tabular">{specValue(k, v)}</dd>
              </Fragment>
            ))}
            {item.specs.powerCurve && (
              <>
                <dt className="text-muted">Kennlinie</dt>
                <dd className="tabular">{item.specs.powerCurve.map(([x, y]) => `${fmt(x, 1)} m/s: ${fmt(y)} W`).join(" · ")}</dd>
              </>
            )}
          </dl>
          {item.datasheetUrl && (
            <a href={item.datasheetUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-sm text-accent underline">
              Datenblatt beim Hersteller
            </a>
          )}
          {item.notes && <p className="mt-2 text-xs text-muted">{item.notes}</p>}
        </div>
        <Offers item={item} admin={admin} reload={reload} />
      </div>

      <div>
        {preview ? (
          <div className="rounded-lg border border-line bg-surface p-3">
            <h3 className="mb-1 text-sm font-semibold">Ins Szenario übernehmen</h3>
            {item.category === "module" && (
              <div className="mb-3 max-w-xs">
                <NumberField
                  label="Unterkonstruktion und Montage je Modul"
                  value={mounting}
                  min={0}
                  step={5}
                  unit="€"
                  hint="Annahme, durch den Wert aus dem Installateursangebot ersetzen"
                  onChange={(v) => {
                    setMounting(v);
                    localStorage.setItem(MOUNTING_KEY, String(v));
                  }}
                />
              </div>
            )}
            {preview.changes.length ? (
              <table className="mb-3 w-full text-sm">
                <tbody>
                  {preview.changes.map((c) => (
                    <tr key={c.label} className="border-b border-line last:border-0">
                      <td className="py-1 pr-3 text-muted">{c.label}</td>
                      <td className="tabular py-1 pr-3 text-muted line-through">{c.from}</td>
                      <td className="tabular py-1 font-medium">{c.to}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="mb-3 text-sm text-muted">Das Szenario enthält diese Werte bereits.</p>
            )}
            {item.category === "inverter" && (
              <p className="mb-3 text-xs text-muted">Der Optimierer rechnet danach mit dieser festen Wechselrichterleistung statt mit dem Verhältnis zur Modulleistung.</p>
            )}
            {item.category === "battery" && (
              <p className="mb-3 text-xs text-muted">Der Preis wird je kWh umgelegt, damit der Optimierer andere Größen linear hochrechnen kann.</p>
            )}
            <div className="flex items-center gap-3">
              <Button
                variant="primary"
                disabled={!preview.changes.length}
                onClick={() => {
                  set((d) => {
                    Object.assign(d, applyComponent(d, item, { mountingPerPanel: mounting }).scenario);
                  });
                  setApplied(true);
                }}
              >
                Übernehmen
              </Button>
              {applied && !preview.changes.length && <span className="text-sm text-good">Übernommen</span>}
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted">Zubehör geht nicht direkt in die Rechnung ein. Den Preis bei Bedarf unter „Preise“ in die Fixkosten aufnehmen.</p>
        )}
      </div>
    </div>
  );
}

function Offers({ item, admin, reload }: { item: CatalogItem; admin: boolean; reload: () => Promise<void> }) {
  const [url, setUrl] = useState("");
  const [shop, setShop] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setMsg(null);
    try {
      setMsg(await fn());
      await reload();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Fehler");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">Angebote</h3>
      {item.offers.length === 0 && <p className="text-sm text-muted">Noch keine Shop-Seite hinterlegt.</p>}
      <ul className="space-y-1.5 text-sm">
        {item.offers.map((o) => {
          const st = offerStatus(o);
          return (
            <li key={o.id} className="flex flex-wrap items-baseline gap-x-3">
              <a href={o.url} target="_blank" rel="noopener noreferrer" className="text-accent underline">
                {o.shop}
              </a>
              <span className="tabular font-medium">{o.price !== null ? `${fmt(o.price, 2)} ${o.currency === "EUR" || !o.currency ? "€" : o.currency}` : "–"}</span>
              <span className={`text-xs ${st.tone}`}>{st.text}</span>
              <span className="text-xs text-muted">Stand {date(o.checkedAt)}</span>
              {admin && (
                <button
                  type="button"
                  className="text-xs text-bad underline"
                  disabled={busy}
                  onClick={() => void run(async () => (await call(`/api/catalog/offers/${o.id}`, { method: "DELETE" }), "Angebot entfernt"))}
                >
                  entfernen
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {item.priceRef !== null && (
        <p className="mt-2 text-xs text-muted">
          Richtwert {fmt(item.priceRef, item.priceRef < 100 ? 2 : 0)} € (Recherche vom {date(item.priceRefDate)})
        </p>
      )}

      {admin && (
        <div className="mt-3 space-y-2 rounded-lg border border-dashed border-line p-3">
          <p className="text-xs text-muted">Admin: Produktseite eines Shops hinzufügen. Die Seite braucht einen maschinenlesbaren Preis (schema.org).</p>
          <div className="flex flex-wrap gap-2">
            <input
              className="h-9 min-w-64 flex-1 rounded-lg border border-line bg-surface px-2.5 text-sm outline-none focus:border-accent"
              placeholder="https://shop.example/produkt"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <input
              className="h-9 w-40 rounded-lg border border-line bg-surface px-2.5 text-sm outline-none focus:border-accent"
              placeholder="Shopname"
              value={shop}
              onChange={(e) => setShop(e.target.value)}
            />
            <Button
              disabled={busy || !url}
              onClick={() =>
                void run(async () => {
                  const r = await call<{ check: { status: string; price: number | null; error: string | null } }>(`/api/catalog/${item.id}/offers`, {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ url, shop }),
                  });
                  setUrl("");
                  setShop("");
                  return r.check.status === "ok" ? `Preis gelesen: ${fmt(r.check.price, 2)} €` : `Gespeichert, aber ${r.check.error ?? "kein Preis gelesen"}`;
                })
              }
            >
              Hinzufügen
            </Button>
            <Button
              disabled={busy || !item.offers.length}
              onClick={() =>
                void run(async () => {
                  const r = await call<{ checked: number; ok: number }>("/api/catalog/refresh", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ componentId: item.id }),
                  });
                  return `${r.checked} Seiten gelesen, ${r.ok} mit Preis`;
                })
              }
            >
              Preise jetzt lesen
            </Button>
          </div>
          {msg && <p className="text-xs">{msg}</p>}
        </div>
      )}
      {!admin && msg && <p className="mt-2 text-xs">{msg}</p>}
    </div>
  );
}

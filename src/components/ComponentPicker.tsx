"use client";

import { useEffect, useMemo, useState } from "react";
import { applyComponent } from "@/lib/catalog/apply";
import { unitPrice, type CatalogItem } from "@/lib/catalog/types";
import { capexBreakdown, sizesOf } from "@/lib/sim/engine";
import type { Scenario } from "@/lib/sim/types";
import type { SetScenario } from "./InputTabs";
import { Button, Card, euro, fmt } from "./ui";

type Slot = "module" | "inverter" | "battery" | "wind";

const SLOTS: { slot: Slot; label: string }[] = [
  { slot: "module", label: "Modul" },
  { slot: "inverter", label: "Wechselrichter" },
  { slot: "battery", label: "Speicher" },
  { slot: "wind", label: "Windanlage" },
];

let cache: Promise<CatalogItem[]> | null = null;

/** Katalog einmal je Seitenaufruf laden. */
function loadCatalog(): Promise<CatalogItem[]> {
  cache ??= fetch("/api/catalog")
    .then((r) => (r.ok ? r.json() : { items: [] }))
    .then((j: { items: CatalogItem[] }) => j.items)
    .catch(() => {
      cache = null;
      return [];
    });
  return cache;
}

function optionLabel(i: CatalogItem): string {
  const up = unitPrice(i, i.price?.value);
  const price = i.price ? `${fmt(i.price.value, i.price.value < 100 ? 2 : 0)} €` : "ohne Preis";
  return `${i.manufacturer} ${i.model} · ${price}${up ? ` (${fmt(up.value, up.unit === "€/Wp" ? 3 : 0)} ${up.unit})` : ""}`;
}

/** Geräte aus dem Katalog per Auswahlliste ins Szenario setzen, mit Kostenaufstellung. */
export function ComponentPicker({ s, set }: { s: Scenario; set: SetScenario }) {
  const [items, setItems] = useState<CatalogItem[] | null>(null);
  useEffect(() => {
    void loadCatalog().then(setItems);
  }, []);

  const bySlot = useMemo(() => {
    const out: Record<Slot, CatalogItem[]> = { module: [], inverter: [], battery: [], wind: [] };
    for (const i of items ?? []) if (i.category !== "other") out[i.category].push(i);
    for (const list of Object.values(out)) {
      list.sort((a, b) => `${a.manufacturer} ${a.model}`.localeCompare(`${b.manufacturer} ${b.model}`, "de"));
    }
    return out;
  }, [items]);

  const choose = (slot: Slot, id: string) =>
    set((d) => {
      const item = bySlot[slot].find((i) => i.id === id);
      if (!item) {
        d.catalog[slot] = null;
        return;
      }
      Object.assign(d, applyComponent(d, item).scenario);
      d.catalog[slot] = item.id;
      // Wer eine Windanlage auswählt, will sie auch rechnen.
      if (slot === "wind" && d.wind.count === 0) d.wind.count = 1;
    });

  const b = capexBreakdown(s, sizesOf(s));
  const rate = s.costs.laborRate;
  const kw = s.inverter.mode === "fixed" ? s.inverter.fixedKw : ((s.pv.panels * s.pv.panelWp) / 1000) * s.inverter.sizingRatio;
  const rows: [string, string, number][] = [
    [`Module`, `${s.pv.panels} × ${fmt(s.costs.panel, 2)} €`, b.modules],
    [`Unterkonstruktion (Material)`, `${s.pv.panels} × ${fmt(s.costs.mountingMaterial)} €`, b.mountingMaterial],
    [`Montage Module (Arbeit)`, `${fmt(s.pv.panels * s.costs.laborHoursPerPanel, 1)} h × ${fmt(rate)} €`, b.laborPanels],
    [`PV-Fixkosten`, `Gerüst, Elektrik, Anmeldung`, b.pvFixed],
    [`Wechselrichter`, `${fmt(kw, 1)} kW`, b.inverter],
    [`Wechselrichter (Arbeit)`, `${fmt(s.costs.laborHoursInverter, 1)} h × ${fmt(rate)} €`, b.laborInverter],
    [`Speicher`, `${fmt(s.battery.kwh, 1)} kWh`, b.battery],
    [`Speicher (Arbeit)`, `${fmt(s.costs.laborHoursBattery, 1)} h × ${fmt(rate)} €`, b.laborBattery],
    [`Windkraft`, `${s.wind.count} Anlagen`, b.wind],
  ];
  const total = rows.reduce((a, r) => a + r[2], 0);

  return (
    <Card
      title="Komponenten auswählen"
      hint="Die Auswahl setzt Datenblattwerte und Gerätepreis aus dem Katalog. ROI und Investition oben rechnen sofort neu. Arbeit und Material stehen unter „Preise“."
    >
      {!items && <p className="text-sm text-muted">Lade Katalog …</p>}
      {items && (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {SLOTS.map(({ slot, label }) => {
            const id = s.catalog[slot];
            const item = id ? bySlot[slot].find((i) => i.id === id) : undefined;
            const drift = item ? applyComponent(s, item).changes : [];
            return (
              <div key={slot}>
                <label className="block">
                  <span className="mb-1 block text-sm text-muted">{label}</span>
                  <select
                    className="h-9 w-full rounded-lg border border-line bg-surface px-2 text-sm outline-none focus:border-accent"
                    value={item ? item.id : ""}
                    onChange={(e) => choose(slot, e.target.value)}
                  >
                    <option value="">Eigene Werte</option>
                    {bySlot[slot].map((i) => (
                      <option key={i.id} value={i.id}>
                        {optionLabel(i)}
                      </option>
                    ))}
                  </select>
                </label>
                {id && !item && <p className="mt-1 text-xs text-muted">Das gewählte Gerät ist nicht mehr im Katalog.</p>}
                {item && drift.length > 0 && (
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                    Abweichend vom Katalog: {drift.map((c) => `${c.label} ${c.from} statt ${c.to}`).join(", ")}
                    <Button variant="ghost" onClick={() => choose(slot, item.id)}>
                      Katalogwerte setzen
                    </Button>
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      <table className="tabular mt-4 w-full text-sm">
        <tbody>
          {rows
            .filter((r) => r[2] !== 0)
            .map(([label, detail, value]) => (
              <tr key={label} className="border-b border-line">
                <td className="py-1 pr-3">{label}</td>
                <td className="py-1 pr-3 text-muted">{detail}</td>
                <td className="py-1 text-right">{euro(value)}</td>
              </tr>
            ))}
          <tr>
            <td className="pt-2 font-semibold">Investition</td>
            <td className="pt-2 text-muted">davon Arbeit {fmt(b.laborHours, 1)} h, {euro(b.laborPanels + b.laborInverter + b.laborBattery)}</td>
            <td className="pt-2 text-right font-semibold">{euro(total)}</td>
          </tr>
        </tbody>
      </table>
    </Card>
  );
}

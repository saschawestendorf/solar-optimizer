"use client";

import { useState } from "react";
import type { Candidate, OptimizeResult } from "@/lib/sim/optimize";
import type { Objective, Scenario, Sizes } from "@/lib/sim/types";
import { Heatmap } from "./Charts";
import type { SetScenario } from "./InputTabs";
import { Button, Card, euro, fmt, Grid, NumberField, pct, Select, Stat } from "./ui";

const OBJECTIVES: { value: Objective; label: string; short: string; hint: string }[] = [
  { value: "roi", label: "ROI (Überschuss je eingesetztem Euro)", short: "ROI", hint: "Gesamtüberschuss über den Betrachtungszeitraum geteilt durch die Investition." },
  { value: "npv", label: "Kapitalwert (Überschuss in Euro)", short: "Kapitalwert", hint: "Abgezinster Überschuss in Euro; bevorzugt größere Anlagen, solange sie sich lohnen." },
  { value: "irr", label: "Rendite pro Jahr (interner Zinsfuß)", short: "Rendite pro Jahr", hint: "Jährliche Verzinsung des eingesetzten Geldes, vergleichbar mit einer Geldanlage." },
  { value: "autarky", label: "Höchste Autarkie", short: "Autarkie", hint: "Größter Anteil des Verbrauchs aus eigener Erzeugung; bei gleicher Autarkie gewinnt die günstigere Anlage. Mit „Höchstens investieren“ begrenzen." },
  { value: "selfConsumption", label: "Höchster Eigenverbrauch", short: "Eigenverbrauch", hint: "Größter Anteil der Erzeugung, der im Haus bleibt. Ohne Mindestautarkie gewinnt eine sehr kleine Anlage, deshalb eine Mindestautarkie setzen." },
  { value: "minCapex", label: "Geringste Investition", short: "Investition", hint: "Günstigste Auslegung, die alle Bedingungen erfüllt, zum Beispiel mindestens 70 % Autarkie." },
];

export interface OptimizeState {
  running: boolean;
  progress: number;
  result: OptimizeResult | null;
  error?: string;
}

function formatScore(objective: Objective, v: number): string {
  if (objective === "npv") return euro(v);
  if (objective === "minCapex") return euro(-v);
  return pct(v, objective === "irr" ? 1 : 0);
}

export function OptimizeTab({
  s,
  set,
  state,
  onRun,
  onApply,
  ready,
}: {
  s: Scenario;
  set: SetScenario;
  state: OptimizeState;
  onRun: () => void;
  onApply: (sizes: Sizes) => void;
  ready: boolean;
}) {
  const o = s.optimizer;
  const r = state.result;
  const [windIndex, setWindIndex] = useState(0);
  const combos =
    (Math.floor((o.panels.max - o.panels.min) / Math.max(1, o.panels.step)) + 1) *
    (Math.floor((o.battery.max - o.battery.min) / Math.max(0.1, o.battery.step)) + 1) *
    (Math.max(0, o.wind.max - o.wind.min) + 1);
  const wi = r ? Math.min(windIndex, r.windAxis.length - 1) : 0;
  const bestIndex = r?.best
    ? { wind: r.windAxis.indexOf(r.best.sizes.windCount), panel: r.panelAxis.indexOf(r.best.sizes.panels), battery: r.batteryAxis.indexOf(r.best.sizes.batteryKwh) }
    : null;
  const same = (c: Candidate) => c.sizes.panels === s.pv.panels && c.sizes.batteryKwh === s.battery.kwh && c.sizes.windCount === s.wind.count;

  return (
    <div className="space-y-4">
      <Card
        title="Optimierung"
        hint="Alle Kombinationen aus Modulzahl, Speichergröße und Zahl der Windanlagen werden über das ganze Jahr durchgerechnet. Preise, Kurven und Verbrauch kommen aus den anderen Tabs."
      >
        <div className="space-y-3">
          <div className="max-w-md">
            <Select label="Ziel" value={o.objective} options={OBJECTIVES} onChange={(v) => set((d) => void (d.optimizer.objective = v))} />
            <p className="mt-1 text-xs text-muted">{OBJECTIVES.find((x) => x.value === o.objective)?.hint}</p>
          </div>
          <Grid cols={3}>
            <NumberField label="Mindestens Autarkie" value={o.constraints.minAutarky} min={0} max={100} unit="%" hint="0 = keine Vorgabe" onChange={(v) => set((d) => void (d.optimizer.constraints.minAutarky = v))} />
            <NumberField label="Mindestens Eigenverbrauch" value={o.constraints.minSelfConsumption} min={0} max={100} unit="%" hint="0 = keine Vorgabe" onChange={(v) => set((d) => void (d.optimizer.constraints.minSelfConsumption = v))} />
            <NumberField label="Höchstens investieren" value={o.constraints.maxCapex} min={0} step={500} unit="€" hint="0 = keine Vorgabe" onChange={(v) => set((d) => void (d.optimizer.constraints.maxCapex = v))} />
          </Grid>
          {o.objective === "minCapex" && o.constraints.minAutarky === 0 && o.constraints.minSelfConsumption === 0 && (
            <p className="text-xs text-bad">Für „Geringste Investition“ eine Mindestautarkie oder einen Mindesteigenverbrauch angeben, sonst gewinnt die kleinste Anlage.</p>
          )}
          <Grid cols={3}>
            <NumberField label="Module von" value={o.panels.min} min={0} unit="Stück" onChange={(v) => set((d) => void (d.optimizer.panels.min = Math.round(v)))} />
            <NumberField label="Module bis" value={o.panels.max} min={0} unit="Stück" onChange={(v) => set((d) => void (d.optimizer.panels.max = Math.round(v)))} />
            <NumberField label="Schrittweite Module" value={o.panels.step} min={1} unit="Stück" onChange={(v) => set((d) => void (d.optimizer.panels.step = Math.max(1, Math.round(v))))} />
            <NumberField label="Speicher von" value={o.battery.min} min={0} step={0.5} unit="kWh" onChange={(v) => set((d) => void (d.optimizer.battery.min = v))} />
            <NumberField label="Speicher bis" value={o.battery.max} min={0} step={0.5} unit="kWh" onChange={(v) => set((d) => void (d.optimizer.battery.max = v))} />
            <NumberField label="Schrittweite Speicher" value={o.battery.step} min={0.5} step={0.5} unit="kWh" onChange={(v) => set((d) => void (d.optimizer.battery.step = Math.max(0.5, v)))} />
            <NumberField label="Windanlagen von" value={o.wind.min} min={0} max={20} unit="Stück" onChange={(v) => set((d) => void (d.optimizer.wind.min = Math.round(v)))} />
            <NumberField label="Windanlagen bis" value={o.wind.max} min={0} max={20} unit="Stück" onChange={(v) => set((d) => void (d.optimizer.wind.max = Math.round(v)))} />
          </Grid>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" onClick={onRun} disabled={!ready || state.running || combos > 60000}>
              {state.running ? "Rechne …" : "Optimieren"}
            </Button>
            <span className="text-sm text-muted" role="status">
              {!ready && "Zuerst im Tab Standort die Wetterdaten laden."}
              {ready && !state.running && combos <= 60000 && `${fmt(combos)} Kombinationen`}
              {combos > 60000 && <span className="text-bad">Zu viele Kombinationen ({fmt(combos)}). Schrittweite vergrößern oder Bereich verkleinern.</span>}
              {state.running && `${fmt(state.progress * 100)} % gerechnet`}
              {state.error && <span className="text-bad"> {state.error}</span>}
            </span>
          </div>
          {state.running && (
            <div className="h-1.5 overflow-hidden rounded-full bg-sunken">
              <div className="h-full bg-accent transition-[width]" style={{ width: `${state.progress * 100}%` }} />
            </div>
          )}
        </div>
      </Card>

      {r && r.best && (
        <>
          <Card
            title="Beste Auslegung"
            hint={`${fmt(r.evaluated)} Kombinationen in ${fmt(r.durationMs / 1000, 1)} Sekunden gerechnet, ${fmt(r.feasibleCount)} erfüllen die Bedingungen.`}
            actions={
              <Button variant="primary" onClick={() => onApply(r.best!.sizes)} disabled={same(r.best)}>
                {same(r.best) ? "Übernommen" : "Auslegung übernehmen"}
              </Button>
            }
          >
            <Grid>
              <Stat big label={OBJECTIVES.find((x) => x.value === r.objective)!.short} value={formatScore(r.objective, r.best.score)} />
              <Stat label="Module" value={`${r.best.sizes.panels} Stück`} sub={`${fmt((r.best.sizes.panels * s.pv.panelWp) / 1000, 1)} kWp`} />
              <Stat label="Speicher" value={`${fmt(r.best.sizes.batteryKwh, 1)} kWh`} />
              <Stat label="Windanlagen" value={`${r.best.sizes.windCount} Stück`} />
              {r.objective !== "minCapex" && <Stat label="Investition" value={euro(r.best.capex)} />}
              <Stat label="Kapitalwert" value={euro(r.best.npv)} sub={`ROI ${pct(r.best.roi)} · Rendite ${pct(r.best.irr, 1)} pro Jahr`} />
              <Stat label="Amortisation" value={r.best.payback === null ? "nicht erreicht" : `${fmt(r.best.payback, 1)} Jahre`} />
              <Stat label="Autarkie" value={pct(r.best.autarky)} sub={`Eigenverbrauch ${pct(r.best.selfConsumption)}`} />
            </Grid>
          </Card>

          <Card
            title="Module gegen Speicher"
            hint="Jedes Feld ist eine durchgerechnete Auslegung. Das umrandete Feld ist das Optimum. Leere Felder erfüllen die Bedingungen nicht."
            actions={
              r.windAxis.length > 1 ? (
                <div className="w-48">
                  <Select
                    label="Windanlagen"
                    value={wi}
                    options={r.windAxis.map((w, i) => ({ value: i, label: `${w} Stück` }))}
                    onChange={setWindIndex}
                  />
                </div>
              ) : undefined
            }
          >
            <Heatmap
              xValues={r.panelAxis}
              yValues={r.batteryAxis}
              values={r.batteryAxis.map((_, bi) => r.panelAxis.map((_, pi) => r.grid[wi][pi][bi]))}
              xLabel="Module"
              yLabel="Speicher kWh"
              format={(v) => formatScore(r.objective, v)}
              marked={bestIndex && bestIndex.wind === wi ? { x: bestIndex.panel, y: bestIndex.battery } : null}
              onPick={(x, y) => onApply({ panels: r.panelAxis[x], batteryKwh: r.batteryAxis[y], windCount: r.windAxis[wi] })}
            />
          </Card>

          <Card title="Die besten Auslegungen">
            <div className="overflow-auto">
              <table className="tabular w-full min-w-[720px] text-right text-sm">
                <thead className="text-xs text-muted">
                  <tr>
                    {["Module", "Speicher kWh", "Wind", "Investition", "ROI", "Kapitalwert", "Rendite p. a.", "Amortisation", "Autarkie", "Eigenverbr.", ""].map((c, i) => (
                      <th key={i} className="px-2 py-2 font-medium">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {r.top.map((c, i) => (
                    <tr key={i} className="border-t border-line">
                      <td className="px-2 py-1">{c.sizes.panels}</td>
                      <td className="px-2 py-1">{fmt(c.sizes.batteryKwh, 1)}</td>
                      <td className="px-2 py-1">{c.sizes.windCount}</td>
                      <td className="px-2 py-1">{euro(c.capex)}</td>
                      <td className="px-2 py-1">{pct(c.roi)}</td>
                      <td className="px-2 py-1">{euro(c.npv)}</td>
                      <td className="px-2 py-1">{pct(c.irr, 1)}</td>
                      <td className="px-2 py-1">{c.payback === null ? "–" : `${fmt(c.payback, 1)} J.`}</td>
                      <td className="px-2 py-1">{pct(c.autarky)}</td>
                      <td className="px-2 py-1">{pct(c.selfConsumption)}</td>
                      <td className="px-2 py-1">
                        <Button variant="ghost" onClick={() => onApply(c.sizes)} disabled={same(c)}>
                          {same(c) ? "Aktiv" : "Übernehmen"}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
      {r && !r.best && (
        <Card>
          Keine Auslegung im gewählten Bereich erfüllt die Bedingungen. Bereich erweitern (mehr Module, größerer Speicher) oder Vorgaben lockern.
        </Card>
      )}
    </div>
  );
}

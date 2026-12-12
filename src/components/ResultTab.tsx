"use client";

import { useState } from "react";
import { sum } from "@/lib/sim/curves";
import type { Prepared } from "@/lib/sim/engine";
import type { Evaluation, Scenario } from "@/lib/sim/types";
import { LineChart, StackedBars } from "./Charts";
import { MONTHS } from "./InputTabs";
import { Card, euro, fmt, Grid, pct, Stat } from "./ui";

const HOUR_MS = 3_600_000;

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <tr className={strong ? "font-semibold" : ""}>
      <td className="py-1 pr-4">{label}</td>
      <td className="tabular py-1 text-right">{value}</td>
    </tr>
  );
}

export function ResultTab({ s, prepared, result }: { s: Scenario; prepared: Prepared; result: Evaluation }) {
  const [week, setWeek] = useState(26);
  const { first, econ } = result;
  const m = first.monthly!;
  const h = first.hourly!;
  const kwh = (v: number) => `${fmt(v)} kWh`;

  const start = Math.min((week - 1) * 168, Math.max(0, prepared.n - 168));
  const slice = (a: Float32Array) => a.subarray(start, start + 168);
  const weekStart = Date.UTC(s.site.year, 0, 1) + (start + s.site.utcOffset) * HOUR_MS;
  const dayLabel = (i: number) => {
    const d = new Date(weekStart + i * HOUR_MS);
    return `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}. ${String(d.getUTCHours()).padStart(2, "0")} Uhr`;
  };
  const dateOnly = (i: number) => dayLabel(i).slice(0, 6);

  const generation = first.pv + first.wind;
  const losses = generation + first.gridImport - first.load - first.gridExport;
  const years = [0, ...econ.rows.map((r) => r.year)];
  const cumulative = [-econ.capex.total, ...econ.rows.map((r) => r.cumulative)];
  const equity = econ.capex.total * (1 - s.finance.loanShare / 100);
  const cumulativeLiquidity = [-equity, ...econ.rows.map((r) => r.cumulativeLiquidity)];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,3fr)]">
        <Stat
          big
          label="ROI pro Jahr"
          value={pct(econ.irr, 1)}
          sub={`So verzinst sich das eingesetzte Geld jedes Jahr (interner Zinsfuß), vergleichbar mit einer Geldanlage. Gesamt: ${euro(econ.rows.at(-1)?.cumulative)} Überschuss nach ${s.life.horizon} Jahren auf ${euro(econ.capex.total)} Investition = ${pct(econ.roi)}.`}
        />
        <Grid>
          <Stat label="Kapitalwert" value={euro(econ.npv)} sub={`bei ${fmt(s.finance.discountRate, 1)} % Kalkulationszins`} />
          <Stat label={`ROI über ${s.life.horizon} Jahre`} value={pct(econ.roi)} sub="Gesamtüberschuss geteilt durch Investition, nicht annualisiert" />
          <Stat label="Amortisation" value={econ.payback === null ? "nicht erreicht" : `${fmt(econ.payback, 1)} Jahre`} />
          <Stat label="Stromgestehungskosten" value={econ.lcoe === null ? "–" : `${fmt(econ.lcoe, 1)} ct/kWh`} />
          <Stat label="Autarkie" value={pct(first.autarky)} sub="Anteil des Verbrauchs aus eigener Erzeugung" />
          <Stat label="Eigenverbrauchsquote" value={pct(first.selfConsumption)} sub="Anteil der Erzeugung, der im Haus bleibt" />
          <Stat label="Stromkosten im ersten Jahr" value={euro(econ.costYear1)} sub={`ohne Anlage ${euro(econ.baselineCostYear1)}`} />
          <Stat label="Anlage" value={`${fmt(econ.kwp, 1)} kWp`} sub={`Wechselrichter ${fmt(econ.inverterKw, 1)} kW · Speicher ${fmt(result.sizes.batteryKwh, 1)} kWh · Wind ${result.sizes.windCount}`} />
        </Grid>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Woher kommt der Strom?" hint="Deckung des Verbrauchs je Monat im ersten Jahr.">
          <StackedBars
            categories={MONTHS}
            unit="kWh"
            series={[
              { name: "Direkt aus Erzeugung", color: "var(--pv)", values: m.direct },
              { name: "Aus dem Speicher", color: "var(--battery)", values: m.batteryDischarge },
              { name: "Aus dem Netz", color: "var(--grid)", values: m.gridImport },
            ]}
          />
        </Card>
        <Card title="Erzeugung und Verbrauch" hint="Erzeugung je Monat als Balken, Verbrauch als Linie.">
          <StackedBars
            categories={MONTHS}
            unit="kWh"
            series={[
              { name: "Photovoltaik", color: "var(--pv)", values: m.pv },
              { name: "Wind", color: "var(--wind)", values: m.wind },
            ]}
            line={{ name: "Verbrauch", color: "var(--load)", values: m.load }}
          />
        </Card>
      </div>

      <Card
        title="Wochenverlauf"
        hint="Stundenwerte einer Woche."
        actions={
          <label className="flex items-center gap-2 text-sm text-muted">
            Woche {week} ab {dateOnly(0)}
            <input type="range" min={1} max={52} value={week} onChange={(e) => setWeek(Number(e.target.value))} className="w-48 accent-[var(--accent)]" />
          </label>
        }
      >
        <LineChart
          unit="kW"
          width={1200}
          height={260}
          tickEvery={24}
          label={(i) => (i % 24 === 0 ? dateOnly(i) : dayLabel(i))}
          series={[
            { name: "Photovoltaik", color: "var(--pv)", values: slice(h.pv) },
            { name: "Wind", color: "var(--wind)", values: slice(h.wind) },
            { name: "Verbrauch", color: "var(--load)", values: slice(h.load) },
          ]}
        />
        <div className="mt-3">
          <LineChart
            unit="kWh"
            width={1200}
            height={150}
            tickEvery={24}
            label={(i) => (i % 24 === 0 ? dateOnly(i) : dayLabel(i))}
            series={[{ name: "Speicherfüllstand", color: "var(--battery)", values: slice(h.soc) }]}
          />
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Strombilanz im ersten Jahr">
          <table className="w-full text-sm">
            <tbody>
              <Row label="Erzeugung Photovoltaik" value={kwh(first.pv)} />
              <Row label="Erzeugung Wind" value={kwh(first.wind)} />
              <Row label="Netzbezug" value={kwh(first.gridImport)} />
              <Row label="Summe Zufluss" value={kwh(generation + first.gridImport)} strong />
              <tr>
                <td colSpan={2} className="h-3" />
              </tr>
              <Row label="Verbrauch Haushalt" value={kwh(sum(prepared.household))} />
              <Row label="Verbrauch Wärmepumpe" value={kwh(sum(prepared.heatPump))} />
              <Row label="Verbrauch Elektroauto" value={kwh(sum(prepared.ev))} />
              <Row label="Einspeisung" value={kwh(first.gridExport)} />
              <Row label="Speicherverluste" value={kwh(losses)} />
              <Row label="Summe Abfluss" value={kwh(first.load + first.gridExport + losses)} strong />
              <tr>
                <td colSpan={2} className="h-3" />
              </tr>
              <Row label="Direkt verbraucht" value={kwh(first.direct)} />
              <Row label="In den Speicher geladen" value={kwh(first.batteryCharge)} />
              <Row label="Aus dem Speicher entnommen" value={kwh(first.batteryDischarge)} />
            </tbody>
          </table>
        </Card>
        <Card title="Investition">
          <table className="w-full text-sm">
            <tbody>
              <Row label={`Module (${result.sizes.panels} Stück), Montage und Arbeit`} value={euro(econ.capex.pv)} />
              <Row label={`Wechselrichter (${fmt(econ.inverterKw, 1)} kW)`} value={euro(econ.capex.inverter)} />
              <Row label={`Speicher (${fmt(result.sizes.batteryKwh, 1)} kWh)`} value={euro(econ.capex.battery)} />
              <Row label={`Windkraft (${result.sizes.windCount} Anlagen)`} value={euro(econ.capex.wind)} />
              <Row label="Summe" value={euro(econ.capex.total)} strong />
              <tr>
                <td colSpan={2} className="h-3" />
              </tr>
              <Row label="Davon Kredit" value={euro(econ.capex.total - equity)} />
              <Row label="Davon Eigenkapital" value={euro(equity)} />
              <Row label="Kreditrate pro Jahr" value={euro(econ.rows[0]?.loanPayment)} />
            </tbody>
          </table>
        </Card>
      </div>

      <Card title="Liquidität" hint="Aufgelaufener Überschuss über die Jahre. Jahr 0 ist die Investition.">
        <LineChart
          unit="€"
          width={1200}
          height={260}
          digits={0}
          tickEvery={Math.max(1, Math.round(years.length / 12))}
          zeroLine
          label={(i) => `Jahr ${years[i]}`}
          series={[
            { name: "Vor Finanzierung", color: "var(--wind)", values: cumulative },
            ...(s.finance.loanShare > 0 ? [{ name: "Nach Kreditrate (Eigenkapital)", color: "var(--grid)", values: cumulativeLiquidity }] : []),
          ]}
        />
        <div className="mt-4 max-h-96 overflow-auto rounded-lg border border-line">
          <table className="tabular w-full min-w-[820px] text-right text-sm">
            <thead className="sticky top-0 bg-sunken text-xs text-muted">
              <tr>
                {["Jahr", "Netzbezug kWh", "Einspeisung kWh", "Ersparnis €", "Vergütung €", "Betrieb €", "Ersatz €", "Restwert €", "Überschuss €", "Kreditrate €", "Liquidität €", "Aufgelaufen €"].map((c) => (
                  <th key={c} className="px-2 py-2 font-medium">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {econ.rows.map((r) => (
                <tr key={r.year} className="border-t border-line">
                  <td className="px-2 py-1">{r.year}</td>
                  <td className="px-2 py-1">{fmt(r.gridImport)}</td>
                  <td className="px-2 py-1">{fmt(r.gridExport)}</td>
                  <td className="px-2 py-1">{fmt(r.savings)}</td>
                  <td className="px-2 py-1">{fmt(r.feedInRevenue)}</td>
                  <td className="px-2 py-1">{fmt(-r.opex)}</td>
                  <td className="px-2 py-1">{fmt(-r.replacement)}</td>
                  <td className="px-2 py-1">{fmt(r.residual)}</td>
                  <td className="px-2 py-1 font-medium">{fmt(r.net)}</td>
                  <td className="px-2 py-1">{fmt(-r.loanPayment)}</td>
                  <td className="px-2 py-1">{fmt(r.liquidity)}</td>
                  <td className={`px-2 py-1 font-medium ${r.cumulativeLiquidity < 0 ? "text-bad" : "text-good"}`}>{fmt(r.cumulativeLiquidity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

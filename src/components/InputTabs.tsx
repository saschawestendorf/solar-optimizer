"use client";

import { useMemo, useState } from "react";
import { sum } from "@/lib/sim/curves";
import { APPLIANCE_TEMPLATES, applianceFromTemplate, newId, SITE_PRESETS, WIND_CURVE_MICRO, WIND_CURVE_SMALL } from "@/lib/sim/defaults";
import { capexBreakdown, sizesOf, type Prepared } from "@/lib/sim/engine";
import type { Scenario, Weather } from "@/lib/sim/types";
import { StackedBars } from "./Charts";
import { ComponentPicker } from "./ComponentPicker";
import { BarCurve, XYCurve } from "./CurveEditors";
import { Button, Card, fmt, Grid, NumberField, Select, Stat, TextField, Toggle } from "./ui";

export type SetScenario = (fn: (draft: Scenario) => void) => void;

export const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const SECTORS = ["N", "NO", "O", "SO", "S", "SW", "W", "NW"];

interface TabProps {
  s: Scenario;
  set: SetScenario;
}

export interface WeatherState {
  status: "idle" | "checking" | "missing" | "loading" | "ready" | "error";
  error?: string;
}

export function SiteTab({
  s,
  set,
  weather,
  prepared,
  state,
  onDownload,
}: TabProps & { weather: Weather | null; prepared: Prepared | null; state: WeatherState; onDownload: () => void }) {
  const maxYear = new Date().getFullYear() - 1;
  const stats = useMemo(() => {
    if (!weather || !prepared) return null;
    const n = weather.ghi.length;
    const ghiMonth = new Array<number>(12).fill(0);
    const windMonth = new Array<number>(12).fill(0);
    const hoursMonth = new Array<number>(12).fill(0);
    const histogram = new Array<number>(16).fill(0);
    let below5 = 0;
    for (let i = 0; i < n; i++) {
      const m = prepared.month[i];
      ghiMonth[m] += weather.ghi[i] / 1000;
      windMonth[m] += prepared.windSpeed[i];
      hoursMonth[m] += 1;
      histogram[Math.min(15, Math.floor(prepared.windSpeed[i]))] += 1;
      if (prepared.windSpeed[i] < 5) below5 += 1;
    }
    return {
      ghi: sum(weather.ghi) / 1000,
      temp: sum(weather.t2m) / n,
      ws10: sum(weather.ws10) / n,
      ws50: sum(weather.ws50) / n,
      hub: sum(prepared.windSpeed) / n,
      below5: below5 / n,
      ghiMonth,
      windMonth: windMonth.map((v, m) => (hoursMonth[m] ? v / hoursMonth[m] : 0)),
      histogram,
    };
  }, [weather, prepared]);

  return (
    <div className="space-y-4">
      <Card title="Standort" hint="Die Wetterdaten kommen als Stundenwerte von NASA POWER: Sonneneinstrahlung, Temperatur, Windstärke und Windrichtung.">
        <Grid>
          <Select
            label="Ort wählen"
            value={SITE_PRESETS.find((p) => p.lat === s.site.lat && p.lon === s.site.lon)?.name ?? ""}
            options={[{ value: "", label: "Eigene Koordinaten" }, ...SITE_PRESETS.map((p) => ({ value: p.name, label: p.name }))]}
            onChange={(name) => {
              const preset = SITE_PRESETS.find((p) => p.name === name);
              if (preset) set((d) => Object.assign(d.site, { name: preset.name, lat: preset.lat, lon: preset.lon }));
            }}
          />
          <NumberField label="Breitengrad" value={s.site.lat} step={0.01} min={-90} max={90} unit="°" onChange={(v) => set((d) => void (d.site.lat = v))} />
          <NumberField label="Längengrad" value={s.site.lon} step={0.01} min={-180} max={180} unit="°" onChange={(v) => set((d) => void (d.site.lon = v))} />
          <NumberField label="Wetterjahr" value={s.site.year} min={2001} max={maxYear} onChange={(v) => set((d) => void (d.site.year = Math.round(v)))} />
          <NumberField label="Zeitzone (Abstand zu UTC)" value={s.site.utcOffset} min={-12} max={14} unit="h" onChange={(v) => set((d) => void (d.site.utcOffset = v))} />
          <NumberField
            label="Bodenreflexion (Albedo)"
            value={s.site.albedo}
            step={0.05}
            min={0}
            max={1}
            hint="0,2 für Rasen und Dächer, höher bei Schnee oder Wasser"
            onChange={(v) => set((d) => void (d.site.albedo = v))}
          />
          <div className="flex items-end pb-2">
            <Toggle label="Sommerzeit berücksichtigen" checked={s.site.dst} onChange={(v) => set((d) => void (d.site.dst = v))} />
          </div>
        </Grid>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button variant="primary" onClick={onDownload} disabled={state.status === "loading" || state.status === "checking" || state.status === "ready"}>
            {state.status === "loading" ? "Lade von NASA …" : "Wetterdaten von NASA laden"}
          </Button>
          <span className="text-sm text-muted" role="status">
            {state.status === "ready" && `Wetterdaten für ${s.site.year} sind geladen (${fmt(weather?.ghi.length)} Stunden).`}
            {state.status === "missing" && "Für diesen Standort und dieses Jahr liegen noch keine Daten vor. Der Download dauert etwa 20 Sekunden und ist nur einmal nötig."}
            {state.status === "checking" && "Prüfe gespeicherte Daten …"}
            {state.status === "loading" && "Ein Jahr mit Stundenwerten wird geladen und gespeichert."}
            {state.status === "error" && <span className="text-bad">{state.error}</span>}
          </span>
        </div>
      </Card>

      {stats && (
        <>
          <Grid>
            <Stat label="Globalstrahlung im Jahr" value={`${fmt(stats.ghi)} kWh/m²`} sub="auf die Horizontale, inklusive Bewölkung" />
            <Stat label="Mittlere Temperatur" value={`${fmt(stats.temp, 1)} °C`} />
            <Stat label="Mittlerer Wind in 10 m / 50 m" value={`${fmt(stats.ws10, 1)} / ${fmt(stats.ws50, 1)} m/s`} sub="Rohdaten der NASA für die Rasterzelle" />
            <Stat label="Mittlerer Wind an der Anlage" value={`${fmt(stats.hub, 1)} m/s`} sub={`${fmt(stats.below5 * 100)} % der Stunden unter 5 m/s`} />
          </Grid>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Sonne je Monat" hint="Globalstrahlung auf die Horizontale.">
              <StackedBars categories={MONTHS} series={[{ name: "Globalstrahlung", color: "var(--pv)", values: stats.ghiMonth }]} unit="kWh/m²" />
            </Card>
            <Card title="Wind je Monat" hint="Mittlere Windgeschwindigkeit an der Anlage nach Höhen- und Standortkorrektur.">
              <StackedBars categories={MONTHS} series={[{ name: "Wind", color: "var(--wind)", values: stats.windMonth }]} unit="m/s" digits={1} />
            </Card>
          </div>
          <Card title="Wie oft weht welcher Wind?" hint="Stunden im Jahr je Windgeschwindigkeit an der Anlage. Die Korrekturen stehen im Tab Anlage unter Windkraft.">
            <StackedBars
              categories={stats.histogram.map((_, i) => (i === 15 ? "15+" : `${i}–${i + 1}`))}
              series={[{ name: "Stunden", color: "var(--wind)", values: stats.histogram }]}
              unit="Stunden (Klassen in m/s)"
              width={1200}
              height={260}
            />
          </Card>
        </>
      )}
    </div>
  );
}

export function LoadTab({ s, set, prepared }: TabProps & { prepared: Prepared | null }) {
  const [open, setOpen] = useState<string | null>(null);
  const [template, setTemplate] = useState(APPLIANCE_TEMPLATES[0].name);
  const totals = prepared ? { household: sum(prepared.household), heatPump: sum(prepared.heatPump), ev: sum(prepared.ev) } : null;
  const yearKwh = (a: { count: number; weekday: number[]; weekend: number[] }) =>
    (a.count * (sum(a.weekday) * 261 + sum(a.weekend) * 104)) / 1000;

  return (
    <div className="space-y-4">
      {totals && (
        <Grid>
          <Stat label="Haushalt" value={`${fmt(totals.household)} kWh`} sub="pro Jahr" />
          <Stat label="Wärmepumpe" value={`${fmt(totals.heatPump)} kWh`} sub={s.heatPump.enabled ? "pro Jahr, Strom" : "nicht aktiv"} />
          <Stat label="Elektroauto" value={`${fmt(totals.ev)} kWh`} sub={s.ev.enabled ? "pro Jahr" : "nicht aktiv"} />
          <Stat label="Gesamtverbrauch" value={`${fmt(totals.household + totals.heatPump + totals.ev)} kWh`} sub="pro Jahr" />
        </Grid>
      )}

      <Card
        title="Haushalt"
        hint="Die Verbrauchskurve setzt sich aus einzelnen Verbrauchern zusammen. Jeder hat eine Tageskurve für Werktage und eine für das Wochenende."
        actions={
          <div className="flex gap-2">
            <div className="w-56">
              <Select value={template} onChange={setTemplate} options={APPLIANCE_TEMPLATES.map((t) => ({ value: t.name, label: t.name }))} />
            </div>
            <Button
              onClick={() => {
                const t = APPLIANCE_TEMPLATES.find((x) => x.name === template)!;
                const a = applianceFromTemplate(t);
                set((d) => void d.household.appliances.push(a));
                setOpen(a.id);
              }}
            >
              Vorlage hinzufügen
            </Button>
            <Button
              onClick={() => {
                const id = newId();
                set((d) =>
                  void d.household.appliances.push({
                    id,
                    name: "Eigener Verbraucher",
                    enabled: true,
                    count: 1,
                    weekday: new Array(24).fill(0),
                    weekend: new Array(24).fill(0),
                  }),
                );
                setOpen(id);
              }}
            >
              Leer
            </Button>
          </div>
        }
      >
        <ul className="divide-y divide-line">
          {s.household.appliances.map((a, i) => (
            <li key={a.id} className="py-2">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[var(--accent)]"
                  checked={a.enabled}
                  aria-label={`${a.name} aktiv`}
                  onChange={(e) => set((d) => void (d.household.appliances[i].enabled = e.target.checked))}
                />
                <button type="button" className="min-w-0 flex-1 truncate text-left text-sm font-medium" onClick={() => setOpen(open === a.id ? null : a.id)}>
                  {a.name}
                </button>
                <span className="tabular text-sm text-muted">{fmt(yearKwh(a))} kWh/Jahr</span>
                <div className="w-20">
                  <NumberField compact label="Anzahl" value={a.count} min={0} unit="×" onChange={(v) => set((d) => void (d.household.appliances[i].count = v))} />
                </div>
                <Button variant="ghost" onClick={() => setOpen(open === a.id ? null : a.id)}>
                  {open === a.id ? "Schließen" : "Kurve"}
                </Button>
                <Button variant="danger" onClick={() => set((d) => void d.household.appliances.splice(i, 1))}>
                  Löschen
                </Button>
              </div>
              {open === a.id && (
                <div className="mt-3 space-y-3 rounded-lg bg-sunken p-3">
                  <TextField label="Name" value={a.name} onChange={(v) => set((d) => void (d.household.appliances[i].name = v))} />
                  <div className="grid gap-4 lg:grid-cols-2">
                    <div>
                      <div className="mb-1 text-sm font-medium">Werktag</div>
                      <BarCurve values={a.weekday} unit="W" step={5} minScale={100} color="var(--load)" onChange={(v) => set((d) => void (d.household.appliances[i].weekday = v))} />
                    </div>
                    <div>
                      <div className="mb-1 text-sm font-medium">Wochenende</div>
                      <BarCurve values={a.weekend} unit="W" step={5} minScale={100} color="var(--load)" onChange={(v) => set((d) => void (d.household.appliances[i].weekend = v))} />
                    </div>
                  </div>
                  <Button onClick={() => set((d) => void (d.household.appliances[i].weekend = [...d.household.appliances[i].weekday]))}>
                    Werktag auf Wochenende übertragen
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
        <div className="mt-4">
          <div className="mb-1 text-sm font-medium">Saisonfaktor je Monat</div>
          <BarCurve
            values={s.household.monthFactor}
            labels={MONTHS}
            unit="×"
            step={0.05}
            digits={2}
            minScale={2}
            height={120}
            color="var(--load)"
            onChange={(v) => set((d) => void (d.household.monthFactor = v))}
          />
        </div>
      </Card>

      <Card
        title="Wärmepumpe"
        hint="Der Strombedarf ergibt sich aus der Heizlast bei der jeweiligen Außentemperatur, geteilt durch die Leistungszahl."
        actions={<Toggle label="Wärmepumpe berücksichtigen" checked={s.heatPump.enabled} onChange={(v) => set((d) => void (d.heatPump.enabled = v))} />}
      >
        {s.heatPump.enabled && (
          <div className="space-y-4">
            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <div className="mb-1 text-sm font-medium">Heizlast nach Außentemperatur</div>
                <XYCurve
                  points={s.heatPump.heatLoad}
                  xMin={-20}
                  xMax={30}
                  yMax={Math.max(10, Math.ceil(Math.max(...s.heatPump.heatLoad.map((p) => p[1])) * 1.2))}
                  xUnit="°C"
                  yUnit="kW Wärme"
                  yStep={0.1}
                  color="var(--grid)"
                  onChange={(p) => set((d) => void (d.heatPump.heatLoad = p))}
                />
              </div>
              <div>
                <div className="mb-1 text-sm font-medium">Leistungszahl (COP) nach Außentemperatur</div>
                <XYCurve
                  points={s.heatPump.cop}
                  xMin={-20}
                  xMax={30}
                  yMax={8}
                  xUnit="°C"
                  yUnit="COP"
                  yStep={0.1}
                  color="var(--battery)"
                  onChange={(p) => set((d) => void (d.heatPump.cop = p))}
                />
              </div>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <div className="mb-1 text-sm font-medium">Tagesgang der Heizung (1 = volle Heizlast)</div>
                <BarCurve values={s.heatPump.dayFactor} unit="×" step={0.05} digits={2} minScale={1.5} height={120} color="var(--grid)" onChange={(v) => set((d) => void (d.heatPump.dayFactor = v))} />
              </div>
              <div>
                <div className="mb-1 text-sm font-medium">Warmwasserbereitung über den Tag (Gewichtung)</div>
                <BarCurve values={s.heatPump.dhwProfile} unit="Anteile" step={0.5} digits={1} minScale={3} height={120} color="var(--grid)" onChange={(v) => set((d) => void (d.heatPump.dhwProfile = v))} />
              </div>
            </div>
            <Grid>
              <NumberField label="Warmwasserbedarf" value={s.heatPump.dhwKwhPerDay} step={0.5} min={0} unit="kWh/Tag" onChange={(v) => set((d) => void (d.heatPump.dhwKwhPerDay = v))} />
              <NumberField label="Leistungszahl Warmwasser" value={s.heatPump.dhwCop} step={0.1} min={1} onChange={(v) => set((d) => void (d.heatPump.dhwCop = v))} />
            </Grid>
          </div>
        )}
      </Card>

      <Card
        title="Elektroauto"
        hint="Ladeleistung je Stunde, getrennt nach Werktag und Wochenende."
        actions={<Toggle label="Elektroauto berücksichtigen" checked={s.ev.enabled} onChange={(v) => set((d) => void (d.ev.enabled = v))} />}
      >
        {s.ev.enabled && (
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <div className="mb-1 text-sm font-medium">Werktag</div>
              <BarCurve values={s.ev.weekday} unit="kW" step={0.1} digits={1} minScale={11} color="var(--load)" onChange={(v) => set((d) => void (d.ev.weekday = v))} />
            </div>
            <div>
              <div className="mb-1 text-sm font-medium">Wochenende</div>
              <BarCurve values={s.ev.weekend} unit="kW" step={0.1} digits={1} minScale={11} color="var(--load)" onChange={(v) => set((d) => void (d.ev.weekend = v))} />
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

export function SystemTab({ s, set, prepared }: TabProps & { prepared: Prepared | null }) {
  const windYield = prepared ? sum(prepared.windUnit) : null;
  const yieldOf = (id: string) => {
    const f = prepared?.surfaces.find((x) => x.id === id);
    return f ? f.annual / (s.pv.panelWp / 1000) : null;
  };
  return (
    <div className="space-y-4">
      <ComponentPicker s={s} set={set} />
      <Card title="Photovoltaik" hint="Module werden auf die Dachfläche mit dem höchsten Ertrag zuerst verteilt.">
        <Grid>
          <NumberField label="Anzahl Module" value={s.pv.panels} min={0} unit="Stück" onChange={(v) => set((d) => void (d.pv.panels = Math.round(v)))} />
          <NumberField label="Leistung je Modul" value={s.pv.panelWp} min={50} step={5} unit="Wp" onChange={(v) => set((d) => void (d.pv.panelWp = v))} />
          <NumberField label="Systemverluste" value={s.pv.systemLoss} min={0} max={50} step={0.5} unit="%" hint="Leitungen, Verschmutzung, Verschattung; ohne Wechselrichter" onChange={(v) => set((d) => void (d.pv.systemLoss = v))} />
          <NumberField label="Alterung der Module" value={s.pv.degradation} min={0} max={3} step={0.1} unit="%/Jahr" onChange={(v) => set((d) => void (d.pv.degradation = v))} />
          <NumberField label="Temperaturkoeffizient" value={s.pv.tempCoeff} min={-1} max={0} step={0.01} unit="%/K" onChange={(v) => set((d) => void (d.pv.tempCoeff = v))} />
          <NumberField label="Zelltemperatur NOCT" value={s.pv.noct} min={30} max={60} unit="°C" onChange={(v) => set((d) => void (d.pv.noct = v))} />
        </Grid>

        <div className="mt-4 mb-1 flex items-center justify-between">
          <div>
            <div className="text-sm font-medium">Dachflächen</div>
            <div className="text-xs text-muted">Ausrichtung als Kompasswinkel: 90 Ost · 180 Süd · 270 West</div>
          </div>
          <Button
            onClick={() => set((d) => void d.pv.surfaces.push({ id: newId(), name: "Dachfläche", tilt: 35, azimuth: 180, maxPanels: 10 }))}
            disabled={s.pv.surfaces.length >= 8}
          >
            Fläche hinzufügen
          </Button>
        </div>
        <div className="space-y-2">
          {s.pv.surfaces.map((f, i) => (
            <div key={f.id} className="grid grid-cols-2 items-end gap-2 rounded-lg bg-sunken p-2 sm:grid-cols-6">
              <div className="col-span-2">
                <TextField label="Name" value={f.name} onChange={(v) => set((d) => void (d.pv.surfaces[i].name = v))} />
              </div>
              <NumberField label="Neigung" value={f.tilt} min={0} max={90} unit="°" onChange={(v) => set((d) => void (d.pv.surfaces[i].tilt = v))} />
              <NumberField label="Ausrichtung" value={f.azimuth} min={0} max={359} unit="°" onChange={(v) => set((d) => void (d.pv.surfaces[i].azimuth = v))} />
              <NumberField label="Platz für" value={f.maxPanels} min={0} unit="Module" onChange={(v) => set((d) => void (d.pv.surfaces[i].maxPanels = Math.round(v)))} />
              <div className="flex items-center justify-between gap-2 pb-1">
                <span className="tabular text-sm text-muted">{yieldOf(f.id) === null ? "" : `${fmt(yieldOf(f.id))} kWh/kWp`}</span>
                <Button variant="danger" disabled={s.pv.surfaces.length <= 1} onClick={() => set((d) => void d.pv.surfaces.splice(i, 1))}>
                  Löschen
                </Button>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4">
          <div className="mb-1 text-sm font-medium">Wirkungsgrad der Module nach Einstrahlung (Schwachlichtverhalten)</div>
          <XYCurve points={s.pv.lowLight} xMin={0} xMax={1200} yMax={1.2} xUnit="W/m²" yUnit="relativ" xStep={10} yStep={0.01} color="var(--pv)" onChange={(p) => set((d) => void (d.pv.lowLight = p))} />
        </div>
      </Card>

      <Card title="Wechselrichter">
        <Grid>
          <Select
            label="Auslegung"
            value={s.inverter.mode}
            options={[
              { value: "auto", label: "Passend zur Modulleistung" },
              { value: "fixed", label: "Feste Leistung" },
            ]}
            onChange={(v) => set((d) => void (d.inverter.mode = v))}
          />
          {s.inverter.mode === "auto" ? (
            <NumberField label="Verhältnis zur Modulleistung" value={s.inverter.sizingRatio} min={0.3} max={1.5} step={0.05} hint="0,85 heißt: 10 kWp bekommen 8,5 kW" onChange={(v) => set((d) => void (d.inverter.sizingRatio = v))} />
          ) : (
            <NumberField label="Nennleistung" value={s.inverter.fixedKw} min={0} step={0.5} unit="kW" onChange={(v) => set((d) => void (d.inverter.fixedKw = v))} />
          )}
        </Grid>
        <div className="mt-4">
          <div className="mb-1 text-sm font-medium">Wirkungsgrad nach Auslastung</div>
          <XYCurve points={s.inverter.efficiency} xMin={0} xMax={120} yMax={100} xUnit="% Auslastung" yUnit="% Wirkungsgrad" yStep={0.1} color="var(--pv)" onChange={(p) => set((d) => void (d.inverter.efficiency = p))} />
        </div>
      </Card>

      <Card title="Speicher" hint="Der Füllstand wird Stunde für Stunde fortgeschrieben und durch Kapazität, Ladeleistung und Verluste begrenzt.">
        <Grid>
          <NumberField label="Kapazität" value={s.battery.kwh} min={0} step={0.5} unit="kWh" onChange={(v) => set((d) => void (d.battery.kwh = v))} />
          <NumberField label="Lade- und Entladeleistung" value={s.battery.cRate} min={0.1} max={3} step={0.05} unit="kW je kWh" onChange={(v) => set((d) => void (d.battery.cRate = v))} />
          <NumberField label="Wirkungsgrad Laden" value={s.battery.chargeEff} min={50} max={100} step={0.5} unit="%" onChange={(v) => set((d) => void (d.battery.chargeEff = v))} />
          <NumberField label="Wirkungsgrad Entladen" value={s.battery.dischargeEff} min={50} max={100} step={0.5} unit="%" onChange={(v) => set((d) => void (d.battery.dischargeEff = v))} />
          <NumberField label="Untere Ladegrenze" value={s.battery.minSoc} min={0} max={50} unit="%" onChange={(v) => set((d) => void (d.battery.minSoc = v))} />
          <NumberField label="Selbstentladung" value={s.battery.selfDischarge} min={0} max={20} step={0.5} unit="%/Monat" onChange={(v) => set((d) => void (d.battery.selfDischarge = v))} />
          <NumberField label="Mittlere Kapazität über die Lebensdauer" value={s.battery.avgCapacity} min={50} max={100} unit="%" hint="Berücksichtigt die Alterung des Speichers" onChange={(v) => set((d) => void (d.battery.avgCapacity = v))} />
        </Grid>
      </Card>

      <Card
        title="Windkraft"
        hint="Die Winddaten der NASA gelten für eine große Rasterzelle in freier Lage. Höhe, Standortfaktor und Richtungsfaktoren passen sie an den Aufstellort an."
        actions={
          <div className="flex gap-2">
            <Button onClick={() => set((d) => Object.assign(d.wind, { name: "Mikrowindanlage 0,6 kW (Beispiel)", powerCurve: WIND_CURVE_MICRO.map((p) => [...p]) }))}>
              Vorlage 0,6 kW
            </Button>
            <Button onClick={() => set((d) => Object.assign(d.wind, { name: "Kleinwindanlage 3 kW (Beispiel)", powerCurve: WIND_CURVE_SMALL.map((p) => [...p]) }))}>
              Vorlage 3 kW
            </Button>
          </div>
        }
      >
        <Grid>
          <NumberField label="Anzahl Anlagen" value={s.wind.count} min={0} max={20} unit="Stück" onChange={(v) => set((d) => void (d.wind.count = Math.round(v)))} />
          <TextField label="Bezeichnung" value={s.wind.name} onChange={(v) => set((d) => void (d.wind.name = v))} />
          <NumberField label="Nabenhöhe" value={s.wind.hubHeight} min={2} max={60} unit="m" onChange={(v) => set((d) => void (d.wind.hubHeight = v))} />
          <Select
            label="Winddaten aus"
            value={s.wind.refHeight}
            options={[
              { value: 10, label: "10 m Höhe" },
              { value: 50, label: "50 m Höhe" },
            ]}
            onChange={(v) => set((d) => void (d.wind.refHeight = v))}
          />
          <NumberField label="Höhenexponent" value={s.wind.shear} min={0.05} max={0.6} step={0.01} hint="0,14 offen · 0,25 Ortsrand · 0,35 dichte Bebauung" onChange={(v) => set((d) => void (d.wind.shear = v))} />
          <NumberField label="Standortfaktor auf den Wind" value={s.wind.siteFactor} min={0.2} max={1.3} step={0.05} hint="1 = wie Rohdaten, 0,7 = deutlich abgeschattet" onChange={(v) => set((d) => void (d.wind.siteFactor = v))} />
          <NumberField label="Elektrischer Wirkungsgrad" value={s.wind.elecEff} min={50} max={100} unit="%" onChange={(v) => set((d) => void (d.wind.elecEff = v))} />
          <Stat label="Ertrag je Anlage" value={windYield === null ? "–" : `${fmt(windYield)} kWh`} sub="pro Jahr mit diesen Einstellungen" />
        </Grid>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <div className="mb-1 text-sm font-medium">Leistungskennlinie</div>
            <XYCurve
              points={s.wind.powerCurve}
              xMin={0}
              xMax={24}
              yMax={Math.max(100, Math.ceil((Math.max(...s.wind.powerCurve.map((p) => p[1])) * 1.2) / 100) * 100)}
              xUnit="m/s"
              yUnit="W"
              xStep={0.5}
              yStep={5}
              color="var(--wind)"
              onChange={(p) => set((d) => void (d.wind.powerCurve = p))}
            />
          </div>
          <div>
            <div className="mb-1 text-sm font-medium">Windfaktor je Richtung (Abschattung durch Häuser und Bäume)</div>
            <BarCurve values={s.wind.sectorFactor} labels={SECTORS} unit="×" step={0.05} digits={2} minScale={1.2} color="var(--wind)" onChange={(v) => set((d) => void (d.wind.sectorFactor = v))} />
          </div>
        </div>
      </Card>
    </div>
  );
}

export function MoneyTab({ s, set }: TabProps) {
  return (
    <div className="space-y-4">
      <Card title="Strompreise">
        <Grid>
          <NumberField label="Strompreis" value={s.prices.grid} min={0} step={0.5} unit="ct/kWh" onChange={(v) => set((d) => void (d.prices.grid = v))} />
          <NumberField label="Strompreissteigerung" value={s.prices.gridEscalation} min={-5} max={15} step={0.25} unit="%/Jahr" onChange={(v) => set((d) => void (d.prices.gridEscalation = v))} />
          <NumberField label="Einspeisevergütung" value={s.prices.feedIn} min={0} step={0.1} unit="ct/kWh" onChange={(v) => set((d) => void (d.prices.feedIn = v))} />
          <NumberField label="Vergütung gilt für" value={s.prices.feedInYears} min={0} max={40} unit="Jahre" onChange={(v) => set((d) => void (d.prices.feedInYears = Math.round(v)))} />
          <NumberField label="Erlös danach" value={s.prices.feedInAfter} min={0} step={0.1} unit="ct/kWh" onChange={(v) => set((d) => void (d.prices.feedInAfter = v))} />
        </Grid>
      </Card>

      <Card title="Anschaffungskosten" hint="Die Vorgaben sind Richtwerte. Eigene Angebote hier eintragen.">
        <Grid>
          <NumberField label="Modulpreis" value={s.costs.panel} min={0} step={5} unit="€/Stück" hint="ohne Montage" onChange={(v) => set((d) => void (d.costs.panel = v))} />
          <NumberField label="Montage Material" value={s.costs.mountingMaterial} min={0} step={5} unit="€/Modul" hint="Unterkonstruktion, Haken, Schienen, Klemmen" onChange={(v) => set((d) => void (d.costs.mountingMaterial = v))} />
          <NumberField label="PV-Fixkosten" value={s.costs.pvFixed} min={0} step={100} unit="€" hint="Gerüst, Elektrik, Anmeldung" onChange={(v) => set((d) => void (d.costs.pvFixed = v))} />
          <NumberField label="Wechselrichter Grundpreis" value={s.costs.inverterFixed} min={0} step={50} unit="€" hint="Gerät ohne Arbeit" onChange={(v) => set((d) => void (d.costs.inverterFixed = v))} />
          <NumberField label="Wechselrichter je kW" value={s.costs.inverterPerKw} min={0} step={5} unit="€/kW" onChange={(v) => set((d) => void (d.costs.inverterPerKw = v))} />
          <NumberField label="Speicher Grundpreis" value={s.costs.batteryFixed} min={0} step={50} unit="€" hint="Gerät ohne Arbeit" onChange={(v) => set((d) => void (d.costs.batteryFixed = v))} />
          <NumberField label="Speicher je kWh" value={s.costs.batteryPerKwh} min={0} step={10} unit="€/kWh" onChange={(v) => set((d) => void (d.costs.batteryPerKwh = v))} />
          <NumberField label="Windanlage je Stück" value={s.costs.windPerUnit} min={0} step={100} unit="€" onChange={(v) => set((d) => void (d.costs.windPerUnit = v))} />
          <NumberField label="Wind-Fixkosten" value={s.costs.windFixed} min={0} step={100} unit="€" hint="Mast, Fundament, Anschluss" onChange={(v) => set((d) => void (d.costs.windFixed = v))} />
        </Grid>
      </Card>

      <Card title="Arbeitszeit" hint={`Montage- und Elektroarbeiten als Stunden mal Stundensatz. Bei der aktuellen Anlage ${fmt(capexBreakdown(s, sizesOf(s)).laborHours, 1)} Stunden, ${fmt(capexBreakdown(s, sizesOf(s)).laborHours * s.costs.laborRate)} €.`}>
        <Grid>
          <NumberField label="Stundensatz" value={s.costs.laborRate} min={0} step={5} unit="€/h" onChange={(v) => set((d) => void (d.costs.laborRate = v))} />
          <NumberField label="Arbeitszeit je Modul" value={s.costs.laborHoursPerPanel} min={0} step={0.05} unit="h/Modul" hint="inklusive Unterkonstruktion" onChange={(v) => set((d) => void (d.costs.laborHoursPerPanel = v))} />
          <NumberField label="Arbeitszeit Wechselrichter" value={s.costs.laborHoursInverter} min={0} step={0.5} unit="h" hint="Montage, Anschluss, Inbetriebnahme" onChange={(v) => set((d) => void (d.costs.laborHoursInverter = v))} />
          <NumberField label="Arbeitszeit Speicher" value={s.costs.laborHoursBattery} min={0} step={0.5} unit="h" hint="nur mit Speicher" onChange={(v) => set((d) => void (d.costs.laborHoursBattery = v))} />
        </Grid>
      </Card>

      <Card title="Laufende Kosten">
        <Grid>
          <NumberField label="Betrieb PV und Wechselrichter" value={s.costs.opexPv} min={0} max={10} step={0.1} unit="%/Jahr" hint="Anteil der Anschaffung" onChange={(v) => set((d) => void (d.costs.opexPv = v))} />
          <NumberField label="Betrieb Speicher" value={s.costs.opexBattery} min={0} max={10} step={0.1} unit="%/Jahr" onChange={(v) => set((d) => void (d.costs.opexBattery = v))} />
          <NumberField label="Betrieb Windanlage" value={s.costs.opexWind} min={0} max={10} step={0.1} unit="%/Jahr" onChange={(v) => set((d) => void (d.costs.opexWind = v))} />
          <NumberField label="Versicherung und Zähler" value={s.costs.insurance} min={0} step={10} unit="€/Jahr" onChange={(v) => set((d) => void (d.costs.insurance = v))} />
        </Grid>
      </Card>

      <Card title="Lebensdauer" hint="Am Ende der Lebensdauer wird ein Bauteil ersetzt, solange der Betrachtungszeitraum läuft.">
        <Grid>
          <NumberField label="Betrachtungszeitraum" value={s.life.horizon} min={1} max={40} unit="Jahre" onChange={(v) => set((d) => void (d.life.horizon = Math.round(v)))} />
          <NumberField label="Module" value={s.life.pv} min={1} max={50} unit="Jahre" onChange={(v) => set((d) => void (d.life.pv = Math.round(v)))} />
          <NumberField label="Wechselrichter" value={s.life.inverter} min={1} max={50} unit="Jahre" onChange={(v) => set((d) => void (d.life.inverter = Math.round(v)))} />
          <NumberField label="Speicher" value={s.life.battery} min={1} max={50} unit="Jahre" onChange={(v) => set((d) => void (d.life.battery = Math.round(v)))} />
          <NumberField label="Windanlage" value={s.life.wind} min={1} max={50} unit="Jahre" onChange={(v) => set((d) => void (d.life.wind = Math.round(v)))} />
          <NumberField label="Preisentwicklung Ersatzteile" value={s.life.replacementTrend} min={-10} max={10} step={0.5} unit="%/Jahr" onChange={(v) => set((d) => void (d.life.replacementTrend = v))} />
          <div className="flex items-end pb-2">
            <Toggle label="Restwert am Ende ansetzen" checked={s.life.residual} onChange={(v) => set((d) => void (d.life.residual = v))} />
          </div>
        </Grid>
      </Card>

      <Card title="Zins und Finanzierung" hint="Der ROI wird vor Finanzierung gerechnet. Der Kredit wirkt nur auf die Liquiditätsrechnung.">
        <Grid>
          <NumberField label="Kalkulationszins" value={s.finance.discountRate} min={0} max={20} step={0.25} unit="%/Jahr" onChange={(v) => set((d) => void (d.finance.discountRate = v))} />
          <NumberField label="Kreditanteil" value={s.finance.loanShare} min={0} max={100} step={5} unit="%" onChange={(v) => set((d) => void (d.finance.loanShare = v))} />
          <NumberField label="Kreditzins" value={s.finance.loanRate} min={0} max={20} step={0.1} unit="%/Jahr" onChange={(v) => set((d) => void (d.finance.loanRate = v))} />
          <NumberField label="Kreditlaufzeit" value={s.finance.loanYears} min={1} max={40} unit="Jahre" onChange={(v) => set((d) => void (d.finance.loanYears = Math.round(v)))} />
        </Grid>
      </Card>
    </div>
  );
}

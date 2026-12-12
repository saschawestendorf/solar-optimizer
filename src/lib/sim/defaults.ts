import { OBJECTIVE_IDS, type Appliance, type Scenario, type XY } from "./types";

const flat = (value: number) => new Array<number>(24).fill(value);

/** Tagesprofil aus [Stunde, Wert]-Paaren; alle anderen Stunden sind 0. */
function profile(entries: [number, number][], base = 0): number[] {
  const out = flat(base);
  for (const [hour, value] of entries) out[hour] = value;
  return out;
}

function span(from: number, to: number, value: number, base = 0): number[] {
  const out = flat(base);
  for (let h = from; h < to; h++) out[h] = value;
  return out;
}

export interface ApplianceTemplate {
  name: string;
  weekday: number[];
  weekend: number[];
}

/** Vorlagen für typische Verbraucher. Werte sind mittlere Leistungen je Stunde in Watt. */
export const APPLIANCE_TEMPLATES: ApplianceTemplate[] = [
  { name: "Kühlschrank groß", weekday: flat(45), weekend: flat(45) },
  { name: "Kühlschrank klein", weekday: flat(20), weekend: flat(20) },
  { name: "Gefriertruhe", weekday: flat(30), weekend: flat(30) },
  { name: "Router und Netzwerk", weekday: flat(15), weekend: flat(15) },
  { name: "Standby-Geräte", weekday: flat(25), weekend: flat(25) },
  {
    name: "Kochen am Abend",
    weekday: profile([[18, 1200], [19, 600]]),
    weekend: profile([[12, 900], [18, 1200], [19, 600]]),
  },
  { name: "Kochen mittags", weekday: profile([[12, 1000]]), weekend: profile([[12, 1000]]) },
  { name: "Notebook den ganzen Tag", weekday: span(8, 18, 60), weekend: span(10, 14, 60) },
  { name: "Homeoffice mit PC und Monitoren", weekday: span(8, 17, 180), weekend: flat(0) },
  {
    name: "Licht bei abends anwesend",
    weekday: profile([[6, 60], [7, 60], [17, 100], [18, 120], [19, 120], [20, 120], [21, 120], [22, 80]]),
    weekend: profile([[8, 60], [17, 100], [18, 120], [19, 120], [20, 120], [21, 120], [22, 120], [23, 60]]),
  },
  { name: "Fernseher und Unterhaltung", weekday: span(19, 23, 120), weekend: span(15, 23, 120) },
  {
    name: "Waschmaschine",
    weekday: profile([[18, 250]]),
    weekend: profile([[10, 700], [11, 300]]),
  },
  { name: "Wäschetrockner", weekday: flat(0), weekend: profile([[12, 900], [13, 600]]) },
  { name: "Spülmaschine", weekday: profile([[20, 700], [21, 400]]), weekend: profile([[13, 700], [14, 400]]) },
  { name: "Kaffeemaschine und Wasserkocher", weekday: profile([[6, 150], [7, 150]]), weekend: profile([[8, 150], [9, 150], [15, 100]]) },
  { name: "Umwälzpumpe und Lüftung", weekday: flat(35), weekend: flat(35) },
];

let counter = 0;
export function newId(): string {
  counter += 1;
  return `${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function applianceFromTemplate(t: ApplianceTemplate): Appliance {
  return { id: newId(), name: t.name, enabled: true, count: 1, weekday: [...t.weekday], weekend: [...t.weekend] };
}

export const SITE_PRESETS: { name: string; lat: number; lon: number }[] = [
  { name: "Stralsund", lat: 54.31, lon: 13.09 },
  { name: "Hamburg", lat: 53.55, lon: 10.0 },
  { name: "Berlin", lat: 52.52, lon: 13.4 },
  { name: "Köln", lat: 50.94, lon: 6.96 },
  { name: "Frankfurt am Main", lat: 50.11, lon: 8.68 },
  { name: "München", lat: 48.14, lon: 11.58 },
];

/**
 * Beispielkennlinie einer Mikrowindanlage mit 0,6 kW (Rotor etwa 1,5 m).
 * Auf rund 615 kWh pro Jahr bei 5 m/s Jahresmittel abgestimmt, kein Herstellerdatenblatt.
 */
export const WIND_CURVE_MICRO: XY = [
  [0, 0],
  [3, 0],
  [4, 12],
  [5, 32],
  [6, 62],
  [7, 105],
  [8, 165],
  [9, 240],
  [10, 335],
  [11, 440],
  [12, 540],
  [13, 600],
  [14, 610],
  [20, 610],
  [21, 0],
];

/** Beispielkennlinie einer Kleinwindanlage mit 3 kW auf einem Mast. */
export const WIND_CURVE_SMALL: XY = [
  [0, 0],
  [2.5, 0],
  [3, 40],
  [4, 130],
  [5, 290],
  [6, 520],
  [7, 850],
  [8, 1280],
  [9, 1800],
  [10, 2350],
  [11, 2800],
  [12, 3000],
  [20, 3000],
  [21, 0],
];

const lastFullYear = new Date().getFullYear() - 1;

export function defaultScenario(): Scenario {
  const pick = (name: string) => applianceFromTemplate(APPLIANCE_TEMPLATES.find((t) => t.name === name)!);
  return {
    version: 1,
    name: "Mein Haus",
    site: { name: "Stralsund", lat: 54.31, lon: 13.09, year: lastFullYear, utcOffset: 1, dst: true, albedo: 0.2 },
    household: {
      appliances: [
        pick("Kühlschrank groß"),
        pick("Gefriertruhe"),
        pick("Router und Netzwerk"),
        pick("Standby-Geräte"),
        pick("Kochen am Abend"),
        pick("Notebook den ganzen Tag"),
        pick("Licht bei abends anwesend"),
        pick("Fernseher und Unterhaltung"),
        pick("Waschmaschine"),
        pick("Spülmaschine"),
        pick("Kaffeemaschine und Wasserkocher"),
        pick("Umwälzpumpe und Lüftung"),
      ],
      monthFactor: [1.15, 1.1, 1.05, 1.0, 0.95, 0.9, 0.9, 0.9, 0.95, 1.0, 1.1, 1.15],
    },
    heatPump: {
      enabled: true,
      heatLoad: [
        [-14, 7],
        [-5, 5.1],
        [0, 4],
        [5, 2.7],
        [10, 1.3],
        [15, 0],
        [30, 0],
      ],
      cop: [
        [-15, 2.2],
        [-7, 2.7],
        [2, 3.4],
        [7, 4.2],
        [12, 4.9],
        [20, 5.5],
      ],
      dayFactor: [0.85, 0.85, 0.85, 0.85, 0.85, 0.95, 1.1, 1.1, 1.05, 1, 1, 1, 1, 1, 1, 1, 1.05, 1.1, 1.1, 1.1, 1.05, 1, 0.9, 0.85],
      dhwKwhPerDay: 6,
      dhwCop: 2.8,
      dhwProfile: [0, 0, 0, 0, 0, 1, 2, 1, 0, 0, 0, 1, 2, 1, 0, 0, 0, 1, 2, 2, 1, 0, 0, 0],
    },
    ev: {
      enabled: false,
      weekday: profile([[18, 3.7], [19, 3.7], [20, 3.7]]),
      weekend: profile([[11, 3.7], [12, 3.7]]),
    },
    pv: {
      panels: 24,
      panelWp: 440,
      tempCoeff: -0.3,
      noct: 45,
      systemLoss: 9,
      lowLight: [
        [0, 0.85],
        [100, 0.94],
        [200, 0.97],
        [400, 0.99],
        [800, 1],
        [1200, 1],
      ],
      surfaces: [
        { id: newId(), name: "Dach Süd", tilt: 35, azimuth: 180, maxPanels: 20 },
        { id: newId(), name: "Dach Ost", tilt: 35, azimuth: 90, maxPanels: 14 },
        { id: newId(), name: "Dach West", tilt: 35, azimuth: 270, maxPanels: 14 },
      ],
      degradation: 0.4,
    },
    inverter: {
      mode: "auto",
      sizingRatio: 0.85,
      fixedKw: 10,
      efficiency: [
        [0, 0],
        [2, 80],
        [5, 91],
        [10, 95],
        [20, 96.8],
        [50, 97.5],
        [100, 97],
      ],
    },
    battery: { kwh: 10, cRate: 0.5, chargeEff: 96, dischargeEff: 96, minSoc: 5, selfDischarge: 2, avgCapacity: 90 },
    wind: {
      count: 0,
      name: "Mikrowindanlage 0,6 kW (Beispiel)",
      powerCurve: WIND_CURVE_MICRO,
      hubHeight: 10,
      refHeight: 10,
      shear: 0.25,
      siteFactor: 0.85,
      sectorFactor: [1, 1, 1, 1, 1, 1, 1, 1],
      elecEff: 92,
    },
    prices: { grid: 33, gridEscalation: 2, feedIn: 7.8, feedInYears: 20, feedInAfter: 4 },
    costs: {
      panel: 87,
      mountingMaterial: 50,
      laborRate: 60,
      laborHoursPerPanel: 0.8,
      laborHoursInverter: 4,
      laborHoursBattery: 3,
      pvFixed: 2500,
      inverterFixed: 360,
      inverterPerKw: 110,
      batteryFixed: 620,
      batteryPerKwh: 280,
      windPerUnit: 3500,
      windFixed: 1500,
      opexPv: 1,
      opexBattery: 0.5,
      opexWind: 2,
      insurance: 80,
    },
    life: { horizon: 25, pv: 30, inverter: 15, battery: 15, wind: 20, replacementTrend: -1, residual: true },
    finance: { discountRate: 3, loanShare: 0, loanRate: 4, loanYears: 10 },
    catalog: { module: null, inverter: null, battery: null, wind: null },
    optimizer: {
      objective: "roi",
      constraints: { minAutarky: 0, minSelfConsumption: 0, maxCapex: 0 },
      panels: { min: 0, max: 48, step: 2 },
      battery: { min: 0, max: 20, step: 2.5 },
      wind: { min: 0, max: 2 },
    },
  };
}

function isPlain(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Übernimmt Werte aus input, soweit sie zum Typ der Vorgabe passen. */
function merge<T>(base: T, input: unknown): T {
  if (Array.isArray(base)) {
    if (!Array.isArray(input)) return base;
    const fixed = base.length === 24 || base.length === 12 || base.length === 8;
    if (fixed && base.every((v) => typeof v === "number")) {
      return (input.length === base.length && input.every((v) => Number.isFinite(v)) ? input : base) as T;
    }
    return input as T;
  }
  if (isPlain(base)) {
    if (!isPlain(input)) return base;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(base)) out[key] = merge((base as Record<string, unknown>)[key], input[key]);
    return out as T;
  }
  if (typeof base === "number") return (typeof input === "number" && Number.isFinite(input) ? input : base) as T;
  if (typeof base === "boolean") return (typeof input === "boolean" ? input : base) as T;
  if (typeof base === "string") return (typeof input === "string" ? input.slice(0, 200) : base) as T;
  return base;
}

function hours(v: unknown, fallback: number[]): number[] {
  return Array.isArray(v) && v.length === 24 && v.every((x) => Number.isFinite(x)) ? (v as number[]) : fallback;
}

function curve(v: unknown, fallback: XY): XY {
  if (!Array.isArray(v) || v.length < 2 || v.length > 60) return fallback;
  const ok = v.every((p) => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  return ok ? ([...(v as XY)].sort((a, b) => a[0] - b[0]) as XY) : fallback;
}

/** Prüft ein geladenes oder importiertes Szenario und ergänzt fehlende Werte. */
export function normalizeScenario(input: unknown): Scenario {
  const base = defaultScenario();
  const s = merge(base, input);
  s.version = 1;
  // Ältere Szenarien hatten einen Modulpreis inklusive Montage: Montage dort mit 0 ansetzen, damit die Summe gleich bleibt.
  const oldCosts = isPlain(input) && isPlain((input as { costs?: unknown }).costs) ? ((input as { costs: Record<string, unknown> }).costs) : null;
  if (oldCosts && "panel" in oldCosts && !("laborRate" in oldCosts)) {
    // Bisher steckte die Arbeit im Modulpreis bzw. in den Grundpreisen von Wechselrichter und Speicher.
    const oldLabor = Number(oldCosts.mountingLabor);
    if (!("mountingMaterial" in oldCosts)) s.costs.mountingMaterial = 0;
    s.costs.laborHoursPerPanel = Number.isFinite(oldLabor) && oldLabor > 0 ? Math.round((oldLabor / s.costs.laborRate) * 100) / 100 : 0;
    s.costs.laborHoursInverter = 0;
    s.costs.laborHoursBattery = 0;
  }
  delete (s.costs as unknown as Record<string, unknown>).mountingLabor;
  for (const k of ["module", "inverter", "battery", "wind"] as const) {
    const v = s.catalog[k];
    s.catalog[k] = typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null;
  }
  s.heatPump.heatLoad = curve(s.heatPump.heatLoad, base.heatPump.heatLoad);
  s.heatPump.cop = curve(s.heatPump.cop, base.heatPump.cop);
  s.pv.lowLight = curve(s.pv.lowLight, base.pv.lowLight);
  s.inverter.efficiency = curve(s.inverter.efficiency, base.inverter.efficiency);
  s.wind.powerCurve = curve(s.wind.powerCurve, base.wind.powerCurve);
  s.inverter.mode = s.inverter.mode === "fixed" ? "fixed" : "auto";
  s.wind.refHeight = s.wind.refHeight === 50 ? 50 : 10;
  if (s.optimizer.objective === "irr") s.optimizer.objective = "roi";
  s.optimizer.objective = OBJECTIVE_IDS.includes(s.optimizer.objective) ? s.optimizer.objective : "roi";
  const cons = s.optimizer.constraints;
  const num = (v: unknown, max: number) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(0, Number(v))) : 0);
  s.optimizer.constraints = { minAutarky: num(cons?.minAutarky, 100), minSelfConsumption: num(cons?.minSelfConsumption, 100), maxCapex: num(cons?.maxCapex, 10_000_000) };
  s.household.appliances = (Array.isArray(s.household.appliances) ? s.household.appliances : [])
    .filter(isPlain)
    .slice(0, 60)
    .map((a) => ({
      id: typeof a.id === "string" ? a.id : newId(),
      name: typeof a.name === "string" ? a.name.slice(0, 80) : "Verbraucher",
      enabled: a.enabled !== false,
      count: Number.isFinite(a.count) ? Math.max(0, Number(a.count)) : 1,
      weekday: hours(a.weekday, flat(0)),
      weekend: hours(a.weekend, flat(0)),
    }));
  s.pv.surfaces = (Array.isArray(s.pv.surfaces) ? s.pv.surfaces : [])
    .filter(isPlain)
    .slice(0, 8)
    .map((f) => ({
      id: typeof f.id === "string" ? f.id : newId(),
      name: typeof f.name === "string" ? f.name.slice(0, 80) : "Dachfläche",
      tilt: Number.isFinite(f.tilt) ? Math.min(90, Math.max(0, Number(f.tilt))) : 35,
      azimuth: Number.isFinite(f.azimuth) ? ((Number(f.azimuth) % 360) + 360) % 360 : 180,
      maxPanels: Number.isFinite(f.maxPanels) ? Math.max(0, Math.floor(Number(f.maxPanels))) : 0,
    }));
  if (s.pv.surfaces.length === 0) s.pv.surfaces = base.pv.surfaces;
  return s;
}

/** Stützpunkte einer Kennlinie: [x, y], nach x aufsteigend. */
export type XY = [number, number][];

export interface Appliance {
  id: string;
  name: string;
  enabled: boolean;
  count: number;
  /** Mittlere Leistung je Stunde in Watt, Montag bis Freitag. */
  weekday: number[];
  /** Mittlere Leistung je Stunde in Watt, Samstag und Sonntag. */
  weekend: number[];
}

export interface Surface {
  id: string;
  name: string;
  /** Neigung in Grad (0 = flach, 90 = senkrecht). */
  tilt: number;
  /** Ausrichtung als Kompasswinkel (90 = Ost, 180 = Süd, 270 = West). */
  azimuth: number;
  maxPanels: number;
}

export type Objective = "roi" | "npv" | "irr" | "autarky" | "selfConsumption" | "minCapex";
export const OBJECTIVE_IDS: Objective[] = ["roi", "npv", "irr", "autarky", "selfConsumption", "minCapex"];

export interface Range {
  min: number;
  max: number;
  step: number;
}

export interface Scenario {
  version: 1;
  name: string;
  site: {
    name: string;
    lat: number;
    lon: number;
    year: number;
    /** Zeitzone als Abstand zu UTC in Stunden (Winterzeit). */
    utcOffset: number;
    /** Europäische Sommerzeit berücksichtigen. */
    dst: boolean;
    /** Bodenreflexion (Albedo), 0 bis 1. */
    albedo: number;
  };
  household: {
    appliances: Appliance[];
    /** Saisonfaktor je Monat (Januar bis Dezember). */
    monthFactor: number[];
  };
  heatPump: {
    enabled: boolean;
    /** Außentemperatur in °C → Heizlast in kW (thermisch). */
    heatLoad: XY;
    /** Außentemperatur in °C → Leistungszahl (COP). */
    cop: XY;
    /** Tagesgang der Heizung als Faktor je Stunde (1 = volle Heizlast). */
    dayFactor: number[];
    /** Warmwasserbedarf in kWh (thermisch) pro Tag. */
    dhwKwhPerDay: number;
    dhwCop: number;
    /** Verteilung der Warmwasserbereitung über den Tag (relative Gewichte). */
    dhwProfile: number[];
  };
  ev: {
    enabled: boolean;
    /** Ladeleistung in kW je Stunde, Montag bis Freitag. */
    weekday: number[];
    /** Ladeleistung in kW je Stunde, Samstag und Sonntag. */
    weekend: number[];
  };
  pv: {
    panels: number;
    panelWp: number;
    /** Temperaturkoeffizient der Leistung in % pro Kelvin (negativ). */
    tempCoeff: number;
    /** Zelltemperatur unter Normbedingungen (NOCT) in °C. */
    noct: number;
    /** Systemverluste in % (Leitungen, Verschmutzung, Mismatch) ohne Wechselrichter. */
    systemLoss: number;
    /** Einstrahlung in W/m² → relativer Wirkungsgrad (Schwachlichtverhalten). */
    lowLight: XY;
    surfaces: Surface[];
    /** Leistungsverlust der Module in % pro Jahr. */
    degradation: number;
  };
  inverter: {
    mode: "auto" | "fixed";
    /** Wechselrichterleistung im Verhältnis zur Modulleistung (Modus auto). */
    sizingRatio: number;
    fixedKw: number;
    /** Auslastung in % → Wirkungsgrad in %. */
    efficiency: XY;
  };
  battery: {
    kwh: number;
    /** Maximale Lade- und Entladeleistung in kW je kWh Kapazität. */
    cRate: number;
    chargeEff: number;
    dischargeEff: number;
    /** Untere Ladegrenze in %. */
    minSoc: number;
    /** Selbstentladung in % pro Monat. */
    selfDischarge: number;
    /** Mittlere nutzbare Kapazität über die Lebensdauer in % (Alterung). */
    avgCapacity: number;
  };
  wind: {
    count: number;
    name: string;
    /** Windgeschwindigkeit in m/s → elektrische Leistung in W. */
    powerCurve: XY;
    hubHeight: number;
    /** Höhe der verwendeten Winddaten in m. */
    refHeight: 10 | 50;
    /** Höhenexponent (0,14 offenes Gelände, 0,25 bis 0,4 Bebauung). */
    shear: number;
    /** Pauschaler Standortfaktor auf die Windgeschwindigkeit. */
    siteFactor: number;
    /** Faktor auf die Windgeschwindigkeit je Richtung (N, NO, O, SO, S, SW, W, NW). */
    sectorFactor: number[];
    /** Elektrischer Wirkungsgrad nach der Kennlinie in % (Wechselrichter, Leitung). */
    elecEff: number;
  };
  prices: {
    /** Strompreis in ct/kWh. */
    grid: number;
    /** Strompreissteigerung in % pro Jahr. */
    gridEscalation: number;
    /** Einspeisevergütung in ct/kWh. */
    feedIn: number;
    feedInYears: number;
    /** Erlös je kWh nach Ende der Vergütung in ct/kWh. */
    feedInAfter: number;
  };
  costs: {
    /** Modulpreis je Stück in €, ohne Montage. */
    panel: number;
    /** Unterkonstruktion und Befestigungsmaterial je Modul in €. */
    mountingMaterial: number;
    /** Stundensatz für Montage- und Elektroarbeiten in €. */
    laborRate: number;
    /** Arbeitszeit je Modul inklusive Unterkonstruktion in Stunden. */
    laborHoursPerPanel: number;
    /** Arbeitszeit für Montage und Anschluss des Wechselrichters in Stunden. */
    laborHoursInverter: number;
    /** Arbeitszeit für Montage und Anschluss des Speichers in Stunden. */
    laborHoursBattery: number;
    pvFixed: number;
    inverterFixed: number;
    inverterPerKw: number;
    batteryFixed: number;
    batteryPerKwh: number;
    windPerUnit: number;
    windFixed: number;
    /** Laufende Kosten in % der Anschaffung pro Jahr. */
    opexPv: number;
    opexBattery: number;
    opexWind: number;
    /** Versicherung und Zähler in € pro Jahr. */
    insurance: number;
  };
  life: {
    /** Betrachtungszeitraum in Jahren. */
    horizon: number;
    pv: number;
    inverter: number;
    battery: number;
    wind: number;
    /** Preisentwicklung für Ersatzbeschaffungen in % pro Jahr. */
    replacementTrend: number;
    /** Restwert am Ende des Betrachtungszeitraums ansetzen. */
    residual: boolean;
  };
  finance: {
    /** Kalkulationszins in % pro Jahr. */
    discountRate: number;
    /** Kreditanteil an der Investition in %. */
    loanShare: number;
    loanRate: number;
    loanYears: number;
  };
  /** Im Komponentenkatalog gewählte Geräte (IDs), null = eigene Werte. */
  catalog: {
    module: string | null;
    inverter: string | null;
    battery: string | null;
    wind: string | null;
  };
  optimizer: {
    objective: Objective;
    /** Nebenbedingungen, 0 = aus. Autarkie und Eigenverbrauch in %, Investition in €. */
    constraints: { minAutarky: number; minSelfConsumption: number; maxCapex: number };
    panels: Range;
    battery: Range;
    wind: { min: number; max: number };
  };
}

export interface Weather {
  lat: number;
  lon: number;
  year: number;
  /** Globalstrahlung auf die Horizontale in Wh/m² je Stunde. */
  ghi: number[];
  /** Diffusstrahlung in Wh/m² je Stunde, null wenn nicht vorhanden. */
  dhi: (number | null)[];
  /** Lufttemperatur in °C. */
  t2m: number[];
  /** Windgeschwindigkeit in 10 m Höhe in m/s. */
  ws10: number[];
  /** Windrichtung in 10 m Höhe in Grad. */
  wd10: number[];
  /** Windgeschwindigkeit in 50 m Höhe in m/s. */
  ws50: number[];
}

export interface Sizes {
  panels: number;
  batteryKwh: number;
  windCount: number;
}

export interface Flows {
  pv: number;
  wind: number;
  load: number;
  gridImport: number;
  gridExport: number;
  /** Direkt verbrauchte Erzeugung. */
  direct: number;
  batteryCharge: number;
  batteryDischarge: number;
  selfConsumption: number;
  autarky: number;
  monthly?: {
    pv: number[];
    wind: number[];
    load: number[];
    gridImport: number[];
    gridExport: number[];
    direct: number[];
    batteryDischarge: number[];
  };
  hourly?: {
    pv: Float32Array;
    wind: Float32Array;
    load: Float32Array;
    soc: Float32Array;
    gridImport: Float32Array;
    gridExport: Float32Array;
  };
}

export interface YearRow {
  year: number;
  generation: number;
  gridImport: number;
  gridExport: number;
  gridPrice: number;
  feedInPrice: number;
  savings: number;
  feedInRevenue: number;
  opex: number;
  replacement: number;
  residual: number;
  /** Überschuss vor Finanzierung. */
  net: number;
  cumulative: number;
  loanPayment: number;
  /** Überschuss nach Kreditrate. */
  liquidity: number;
  cumulativeLiquidity: number;
}

export interface Economics {
  capex: { pv: number; inverter: number; battery: number; wind: number; total: number };
  inverterKw: number;
  kwp: number;
  rows: YearRow[];
  /** Gesamt-ROI über den Betrachtungszeitraum (Überschuss / Investition), nicht annualisiert. */
  roi: number;
  npv: number;
  /** Interner Zinsfuß = annualisierter ROI (ROI pro Jahr). */
  irr: number | null;
  payback: number | null;
  /** Stromgestehungskosten in ct/kWh. */
  lcoe: number | null;
  baselineCostYear1: number;
  costYear1: number;
}

export interface Evaluation {
  sizes: Sizes;
  first: Flows;
  last: Flows;
  econ: Economics;
}

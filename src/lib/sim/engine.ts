import { interp } from "./curves";
import { planeOfArray, sunPosition } from "./solar";
import type { Economics, Evaluation, Flows, Scenario, Sizes, Weather, YearRow } from "./types";

const HOUR_MS = 3_600_000;

export interface PreparedSurface {
  id: string;
  name: string;
  maxPanels: number;
  /** Gleichstromleistung eines Moduls in kW je Stunde, nach Systemverlusten. */
  perPanel: Float64Array;
  /** Jahresertrag eines Moduls in kWh (vor Wechselrichter). */
  annual: number;
}

export interface Prepared {
  n: number;
  month: Uint8Array;
  household: Float64Array;
  heatPump: Float64Array;
  ev: Float64Array;
  load: Float64Array;
  /** Dachflächen, nach Ertrag je Modul absteigend sortiert. */
  surfaces: PreparedSurface[];
  /** Leistung einer Windanlage in kW je Stunde. */
  windUnit: Float64Array;
  /** Windgeschwindigkeit auf Nabenhöhe in m/s. */
  windSpeed: Float64Array;
}

/** Letzter Sonntag eines Monats um 01:00 UTC (Umstellzeitpunkt der Sommerzeit). */
function lastSunday(year: number, month: number): number {
  const d = new Date(Date.UTC(year, month + 1, 0, 1));
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.getTime();
}

/** Berechnet alle Zeitreihen, die nicht von der Anlagengröße abhängen. */
export function prepare(s: Scenario, w: Weather): Prepared {
  const n = w.ghi.length;
  const start = Date.UTC(w.year, 0, 1);
  const dstStart = lastSunday(w.year, 2);
  const dstEnd = lastSunday(w.year, 9);

  const month = new Uint8Array(n);
  const household = new Float64Array(n);
  const heatPump = new Float64Array(n);
  const ev = new Float64Array(n);
  const load = new Float64Array(n);
  const windUnit = new Float64Array(n);
  const windSpeed = new Float64Array(n);

  const surfaces: PreparedSurface[] = s.pv.surfaces.map((f) => ({
    id: f.id,
    name: f.name,
    maxPanels: Math.max(0, Math.floor(f.maxPanels)),
    perPanel: new Float64Array(n),
    annual: 0,
  }));

  const appliances = s.household.appliances.filter((a) => a.enabled && a.count > 0);
  const dhwWeight = s.heatPump.dhwProfile.reduce((a, b) => a + Math.max(0, b), 0);
  const lossFactor = 1 - s.pv.systemLoss / 100;
  const tempCoeff = s.pv.tempCoeff / 100;
  const refWind = s.wind.refHeight === 50 ? w.ws50 : w.ws10;
  const heightFactor = Math.pow(Math.max(1, s.wind.hubHeight) / s.wind.refHeight, s.wind.shear);
  const windEff = s.wind.elecEff / 100;

  for (let i = 0; i < n; i++) {
    const utc = start + i * HOUR_MS;
    const offset = s.site.utcOffset + (s.site.dst && utc >= dstStart && utc < dstEnd ? 1 : 0);
    const local = new Date(utc + offset * HOUR_MS);
    const hour = local.getUTCHours();
    const day = local.getUTCDay();
    const weekend = day === 0 || day === 6;
    const m = local.getUTCMonth();
    month[i] = m;
    const temp = w.t2m[i];

    let watts = 0;
    for (const a of appliances) watts += a.count * (weekend ? a.weekend[hour] : a.weekday[hour]);
    household[i] = (watts / 1000) * (s.household.monthFactor[m] ?? 1);

    if (s.heatPump.enabled) {
      const thermal = Math.max(0, interp(s.heatPump.heatLoad, temp)) * (s.heatPump.dayFactor[hour] ?? 1);
      const cop = Math.max(1, interp(s.heatPump.cop, temp));
      const dhw =
        dhwWeight > 0
          ? (s.heatPump.dhwKwhPerDay * Math.max(0, s.heatPump.dhwProfile[hour])) / dhwWeight / Math.max(1, s.heatPump.dhwCop)
          : 0;
      heatPump[i] = thermal / cop + dhw;
    }

    if (s.ev.enabled) ev[i] = Math.max(0, weekend ? s.ev.weekend[hour] : s.ev.weekday[hour]);

    load[i] = household[i] + heatPump[i] + ev[i];

    // Photovoltaik: Sonnenstand zur Stundenmitte.
    const ghi = w.ghi[i];
    if (ghi > 0) {
      const dayOfYear = i / 24 + 1;
      const sun = sunPosition(s.site.lat, s.site.lon, dayOfYear, (i % 24) + 0.5);
      for (let k = 0; k < surfaces.length; k++) {
        const f = s.pv.surfaces[k];
        const poa = planeOfArray(sun, ghi, w.dhi[i], f.tilt, f.azimuth, s.site.albedo);
        if (poa <= 0) continue;
        const cellTemp = temp + (poa / 800) * (s.pv.noct - 20);
        const power =
          (s.pv.panelWp / 1000) *
          (poa / 1000) *
          Math.max(0, interp(s.pv.lowLight, poa)) *
          (1 + tempCoeff * (cellTemp - 25)) *
          lossFactor;
        if (power > 0) {
          surfaces[k].perPanel[i] = power;
          surfaces[k].annual += power;
        }
      }
    }

    // Wind: Höhenkorrektur, Standortfaktor und Abschattung je Richtung.
    const sector = Math.floor((((w.wd10[i] % 360) + 360 + 22.5) % 360) / 45);
    const speed = Math.max(0, refWind[i]) * heightFactor * s.wind.siteFactor * (s.wind.sectorFactor[sector] ?? 1);
    windSpeed[i] = speed;
    windUnit[i] = (Math.max(0, interp(s.wind.powerCurve, speed)) / 1000) * windEff;
  }

  surfaces.sort((a, b) => b.annual - a.annual);
  return { n, month, household, heatPump, ev, load, surfaces, windUnit, windSpeed };
}

/** Größte Modulzahl, die auf die Dachflächen passt. */
export function maxPanels(p: Prepared): number {
  return p.surfaces.reduce((a, f) => a + f.maxPanels, 0);
}

export function inverterKw(s: Scenario, panels: number): number {
  if (panels <= 0) return 0;
  if (s.inverter.mode === "fixed") return Math.max(0, s.inverter.fixedKw);
  return ((panels * s.pv.panelWp) / 1000) * s.inverter.sizingRatio;
}

/**
 * Wechselstromleistung der PV-Anlage je Stunde in kW.
 * Module werden auf die Dachflächen mit dem höchsten Ertrag zuerst verteilt.
 * @param factor Leistungsfaktor durch Alterung (1 = neu)
 */
export function pvOutput(p: Prepared, s: Scenario, panels: number, factor = 1): Float64Array {
  const out = new Float64Array(p.n);
  let rest = Math.max(0, Math.floor(panels));
  if (rest === 0) return out;
  for (const f of p.surfaces) {
    const count = Math.min(rest, f.maxPanels);
    if (count <= 0) continue;
    rest -= count;
    const scale = count * factor;
    for (let i = 0; i < p.n; i++) out[i] += f.perPanel[i] * scale;
  }
  const rated = inverterKw(s, panels - rest);
  if (rated <= 0) return out.fill(0);
  const curve = s.inverter.efficiency;
  for (let i = 0; i < p.n; i++) {
    const dc = out[i];
    if (dc <= 0) continue;
    const eff = interp(curve, (dc / rated) * 100) / 100;
    out[i] = Math.min(dc * eff, rated);
  }
  return out;
}

/** Stundenweise Energiebilanz eines Jahres mit Speicher als laufender Summe. */
export function simulate(
  p: Prepared,
  s: Scenario,
  pv: Float64Array,
  windCount: number,
  batteryKwh: number,
  detail = false,
): Flows {
  const n = p.n;
  const b = s.battery;
  const capacity = Math.max(0, batteryKwh) * (b.avgCapacity / 100);
  const floor = capacity * (b.minSoc / 100);
  const maxPower = Math.max(0, batteryKwh) * b.cRate;
  const chargeEff = b.chargeEff / 100;
  const dischargeEff = b.dischargeEff / 100;
  const keep = 1 - b.selfDischarge / 100 / 730;

  let soc = floor;
  let sumPv = 0;
  let sumWind = 0;
  let sumLoad = 0;
  let sumImport = 0;
  let sumExport = 0;
  let sumDirect = 0;
  let sumCharge = 0;
  let sumDischarge = 0;

  const monthly = detail
    ? {
        pv: new Array<number>(12).fill(0),
        wind: new Array<number>(12).fill(0),
        load: new Array<number>(12).fill(0),
        gridImport: new Array<number>(12).fill(0),
        gridExport: new Array<number>(12).fill(0),
        direct: new Array<number>(12).fill(0),
        batteryDischarge: new Array<number>(12).fill(0),
      }
    : undefined;
  const hourly = detail
    ? {
        pv: new Float32Array(n),
        wind: new Float32Array(n),
        load: new Float32Array(n),
        soc: new Float32Array(n),
        gridImport: new Float32Array(n),
        gridExport: new Float32Array(n),
      }
    : undefined;

  for (let i = 0; i < n; i++) {
    const pvNow = pv[i];
    const windNow = windCount * p.windUnit[i];
    const gen = pvNow + windNow;
    const demand = p.load[i];
    let charge = 0;
    let discharge = 0;
    let imported = 0;
    let exported = 0;
    let direct: number;

    if (capacity > 0) soc = floor + (soc - floor) * keep;

    if (gen >= demand) {
      direct = demand;
      const surplus = gen - demand;
      if (capacity > 0) {
        charge = Math.min(surplus, maxPower, (capacity - soc) / chargeEff);
        if (charge < 0) charge = 0;
        soc += charge * chargeEff;
      }
      exported = surplus - charge;
    } else {
      direct = gen;
      const deficit = demand - gen;
      if (capacity > 0) {
        discharge = Math.min(deficit, maxPower, (soc - floor) * dischargeEff);
        if (discharge < 0) discharge = 0;
        soc -= discharge / dischargeEff;
      }
      imported = deficit - discharge;
    }

    sumPv += pvNow;
    sumWind += windNow;
    sumLoad += demand;
    sumImport += imported;
    sumExport += exported;
    sumDirect += direct;
    sumCharge += charge;
    sumDischarge += discharge;

    if (monthly && hourly) {
      const m = p.month[i];
      monthly.pv[m] += pvNow;
      monthly.wind[m] += windNow;
      monthly.load[m] += demand;
      monthly.gridImport[m] += imported;
      monthly.gridExport[m] += exported;
      monthly.direct[m] += direct;
      monthly.batteryDischarge[m] += discharge;
      hourly.pv[i] = pvNow;
      hourly.wind[i] = windNow;
      hourly.load[i] = demand;
      hourly.soc[i] = soc;
      hourly.gridImport[i] = imported;
      hourly.gridExport[i] = exported;
    }
  }

  const generation = sumPv + sumWind;
  return {
    pv: sumPv,
    wind: sumWind,
    load: sumLoad,
    gridImport: sumImport,
    gridExport: sumExport,
    direct: sumDirect,
    batteryCharge: sumCharge,
    batteryDischarge: sumDischarge,
    selfConsumption: generation > 0 ? (generation - sumExport) / generation : 0,
    autarky: sumLoad > 0 ? (sumLoad - sumImport) / sumLoad : 0,
    monthly,
    hourly,
  };
}

/** Interner Zinsfuß per Bisektion; null, wenn kein Vorzeichenwechsel vorliegt. */
export function irr(flows: number[]): number | null {
  const npvAt = (r: number) => flows.reduce((a, f, t) => a + f / Math.pow(1 + r, t), 0);
  let lo = -0.95;
  let hi = 1;
  let fLo = npvAt(lo);
  const fHi = npvAt(hi);
  if (!Number.isFinite(fLo) || fLo * fHi > 0) return null;
  for (let k = 0; k < 80; k++) {
    const mid = (lo + hi) / 2;
    const fMid = npvAt(mid);
    if (fLo * fMid <= 0) hi = mid;
    else {
      lo = mid;
      fLo = fMid;
    }
  }
  return (lo + hi) / 2;
}

interface Component {
  cost: number;
  life: number;
  opexPct: number;
}

/**
 * Wirtschaftlichkeit über den Betrachtungszeitraum.
 * Die Energieflüsse werden zwischen erstem und letztem Jahr linear interpoliert (Modulalterung).
 */
export function economics(s: Scenario, sizes: Sizes, first: Flows, last: Flows): Economics {
  const c = s.costs;
  const horizon = Math.max(1, Math.round(s.life.horizon));
  const kw = inverterKw(s, sizes.panels);
  const capex = capexOf(s, sizes);

  const components: Component[] = [
    { cost: capex.pv, life: s.life.pv, opexPct: c.opexPv },
    { cost: capex.inverter, life: s.life.inverter, opexPct: c.opexPv },
    { cost: capex.battery, life: s.life.battery, opexPct: c.opexBattery },
    { cost: capex.wind, life: s.life.wind, opexPct: c.opexWind },
  ];
  const trend = 1 + s.life.replacementTrend / 100;
  const replacement = new Array<number>(horizon + 1).fill(0);
  let residual = 0;
  let opexBase = capex.total > 0 ? c.insurance : 0;
  for (const comp of components) {
    if (comp.cost <= 0) continue;
    opexBase += (comp.cost * comp.opexPct) / 100;
    const life = Math.max(1, Math.round(comp.life));
    let bought = 0;
    let price = comp.cost;
    for (let t = life; t < horizon; t += life) {
      price = comp.cost * Math.pow(trend, t);
      replacement[t] += price;
      bought = t;
    }
    if (s.life.residual) residual += price * Math.max(0, 1 - (horizon - bought) / life);
  }

  const discount = s.finance.discountRate / 100;
  const loan = (capex.total * s.finance.loanShare) / 100;
  const loanRate = s.finance.loanRate / 100;
  const loanYears = Math.max(1, Math.round(s.finance.loanYears));
  const annuity =
    loan <= 0 ? 0 : loanRate === 0 ? loan / loanYears : (loan * loanRate) / (1 - Math.pow(1 + loanRate, -loanYears));

  const rows: YearRow[] = [];
  const cash = [-capex.total];
  let cumulative = -capex.total;
  let cumulativeLiquidity = -(capex.total - loan);
  let npv = -capex.total;
  let discountedCost = capex.total;
  let discountedGeneration = 0;
  let payback: number | null = null;

  for (let t = 1; t <= horizon; t++) {
    const mix = horizon > 1 ? (t - 1) / (horizon - 1) : 0;
    const at = (a: number, b: number) => a + (b - a) * mix;
    const gridImport = at(first.gridImport, last.gridImport);
    const gridExport = at(first.gridExport, last.gridExport);
    const generation = at(first.pv + first.wind, last.pv + last.wind);
    const gridPrice = (s.prices.grid / 100) * Math.pow(1 + s.prices.gridEscalation / 100, t - 1);
    const feedInPrice = (t <= s.prices.feedInYears ? s.prices.feedIn : s.prices.feedInAfter) / 100;
    const savings = (first.load - gridImport) * gridPrice;
    const feedInRevenue = gridExport * feedInPrice;
    const opex = opexBase;
    const rest = t === horizon ? residual : 0;
    const net = savings + feedInRevenue - opex - replacement[t] + rest;
    const before = cumulative;
    cumulative += net;
    if (payback === null && cumulative >= 0 && capex.total > 0) payback = net > 0 ? t - 1 + -before / net : t;
    const loanPayment = t <= loanYears ? annuity : 0;
    const liquidity = net - loanPayment;
    cumulativeLiquidity += liquidity;
    const df = Math.pow(1 + discount, t);
    npv += net / df;
    discountedCost += (opex + replacement[t] - rest) / df;
    discountedGeneration += generation / df;
    cash.push(net);
    rows.push({
      year: t,
      generation,
      gridImport,
      gridExport,
      gridPrice,
      feedInPrice,
      savings,
      feedInRevenue,
      opex,
      replacement: replacement[t],
      residual: rest,
      net,
      cumulative,
      loanPayment,
      liquidity,
      cumulativeLiquidity,
    });
  }

  const roi = capex.total > 0 ? cumulative / capex.total : 0;
  const gridPrice1 = s.prices.grid / 100;
  return {
    capex,
    inverterKw: kw,
    kwp: (sizes.panels * s.pv.panelWp) / 1000,
    rows,
    roi,
    roiPerYear: roi / horizon,
    npv: capex.total > 0 ? npv : 0,
    irr: capex.total > 0 ? irr(cash) : null,
    payback,
    lcoe: discountedGeneration > 0 ? (discountedCost / discountedGeneration) * 100 : null,
    baselineCostYear1: first.load * gridPrice1,
    costYear1: first.gridImport * gridPrice1 - first.gridExport * (s.prices.feedIn / 100) + (rows[0]?.opex ?? 0),
  };
}

/** Leistungsfaktor der Module im letzten Jahr des Betrachtungszeitraums. */
export function endOfLifeFactor(s: Scenario): number {
  return Math.pow(1 - s.pv.degradation / 100, Math.max(0, s.life.horizon - 1));
}

/** Simuliert erstes und letztes Jahr und rechnet die Wirtschaftlichkeit. */
export function evaluate(p: Prepared, s: Scenario, requested: Sizes, detail = false): Evaluation {
  const sizes: Sizes = {
    panels: Math.max(0, Math.min(Math.floor(requested.panels), maxPanels(p))),
    batteryKwh: Math.max(0, requested.batteryKwh),
    windCount: Math.max(0, Math.floor(requested.windCount)),
  };
  const pvFirst = pvOutput(p, s, sizes.panels, 1);
  const pvLast = pvOutput(p, s, sizes.panels, endOfLifeFactor(s));
  const first = simulate(p, s, pvFirst, sizes.windCount, sizes.batteryKwh, detail);
  const last = simulate(p, s, pvLast, sizes.windCount, sizes.batteryKwh, false);
  return { sizes, first, last, econ: economics(s, sizes, first, last) };
}

/** Anschaffungskosten je Teil: Geräte, Material und Arbeit (Stunden × Stundensatz). */
export function capexBreakdown(s: Scenario, sizes: Sizes) {
  const c = s.costs;
  const kw = inverterKw(s, sizes.panels);
  const pv = sizes.panels > 0;
  const bat = sizes.batteryKwh > 0;
  return {
    modules: pv ? sizes.panels * c.panel : 0,
    mountingMaterial: pv ? sizes.panels * c.mountingMaterial : 0,
    laborPanels: pv ? sizes.panels * c.laborHoursPerPanel * c.laborRate : 0,
    pvFixed: pv ? c.pvFixed : 0,
    inverter: pv ? c.inverterFixed + kw * c.inverterPerKw : 0,
    laborInverter: pv ? c.laborHoursInverter * c.laborRate : 0,
    battery: bat ? c.batteryFixed + sizes.batteryKwh * c.batteryPerKwh : 0,
    laborBattery: bat ? c.laborHoursBattery * c.laborRate : 0,
    wind: sizes.windCount > 0 ? c.windFixed + sizes.windCount * c.windPerUnit : 0,
    laborHours: (pv ? sizes.panels * c.laborHoursPerPanel + c.laborHoursInverter : 0) + (bat ? c.laborHoursBattery : 0),
  };
}

export function capexOf(s: Scenario, sizes: Sizes) {
  const b = capexBreakdown(s, sizes);
  const capex = {
    pv: b.modules + b.mountingMaterial + b.laborPanels + b.pvFixed,
    inverter: b.inverter + b.laborInverter,
    battery: b.battery + b.laborBattery,
    wind: b.wind,
    total: 0,
  };
  capex.total = capex.pv + capex.inverter + capex.battery + capex.wind;
  return capex;
}

export function sizesOf(s: Scenario): Sizes {
  return { panels: s.pv.panels, batteryKwh: s.battery.kwh, windCount: s.wind.count };
}

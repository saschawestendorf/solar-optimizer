import type { Scenario, XY } from "../sim/types";
import type { CatalogItem } from "./types";

export interface ApplyOptions {
  /** Unterkonstruktion und Montage je Modul in € (nur Module). */
  mountingPerPanel?: number;
  /** Preis überschreiben, sonst der aktuelle Katalogpreis. */
  price?: number | null;
}

export interface Change {
  label: string;
  from: string;
  to: string;
}

const f = (v: number, d = 2) => new Intl.NumberFormat("de-DE", { maximumFractionDigits: d }).format(v);
const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

/** Standardkurve so skalieren, dass ihr Höchstwert dem Datenblatt entspricht. */
function scaleCurve(curve: XY, peak: number): XY {
  const max = Math.max(...curve.map(([, y]) => y));
  if (!(max > 0)) return curve;
  return curve.map(([x, y]) => [x, round((y / max) * peak, 2)]);
}

export const APPLICABLE = new Set(["module", "inverter", "battery", "wind"]);

/**
 * Überträgt Datenblattwerte und Preis einer Komponente ins Szenario.
 * Liefert das geänderte Szenario und eine Liste der Änderungen zur Anzeige.
 */
export function applyComponent(s: Scenario, item: CatalogItem, opts: ApplyOptions = {}): { scenario: Scenario; changes: Change[] } {
  const next: Scenario = structuredClone(s);
  const changes: Change[] = [];
  const price = opts.price ?? item.price?.value ?? null;
  const sp = item.specs;
  const set = <T extends number | string>(label: string, from: T, to: T, write: (v: T) => void, unit = "") => {
    if (from === to) return;
    write(to);
    const show = (v: T) => (typeof v === "number" ? `${f(v)}${unit}` : String(v));
    changes.push({ label, from: show(from), to: show(to) });
  };

  if (item.category === "module") {
    if (sp.wp) set("Leistung je Modul", s.pv.panelWp, sp.wp, (v) => (next.pv.panelWp = v), " Wp");
    if (sp.tempCoeffPmaxPctPerK !== undefined) set("Temperaturkoeffizient", s.pv.tempCoeff, sp.tempCoeffPmaxPctPerK, (v) => (next.pv.tempCoeff = v), " %/K");
    if (sp.nmotC) set("Zelltemperatur NOCT", s.pv.noct, sp.nmotC, (v) => (next.pv.noct = v), " °C");
    if (sp.annualDegradationPct !== undefined) set("Alterung der Module", s.pv.degradation, sp.annualDegradationPct, (v) => (next.pv.degradation = v), " %/Jahr");
    if (price) {
      const mounting = Math.max(0, opts.mountingPerPanel ?? 0);
      set("Modul inklusive Montage", s.costs.panel, round(price + mounting, 0), (v) => (next.costs.panel = v), " €/Stück");
    }
  } else if (item.category === "inverter") {
    if (sp.acKw) {
      set("Wechselrichter", s.inverter.mode === "fixed" ? "feste Leistung" : "automatisch", "feste Leistung", () => (next.inverter.mode = "fixed"));
      set("Nennleistung", s.inverter.fixedKw, sp.acKw, (v) => (next.inverter.fixedKw = v), " kW");
    }
    if (sp.maxEfficiencyPct) {
      const curve = scaleCurve(s.inverter.efficiency, sp.maxEfficiencyPct);
      if (JSON.stringify(curve) !== JSON.stringify(s.inverter.efficiency)) {
        next.inverter.efficiency = curve;
        changes.push({ label: "Wirkungsgradkurve", from: `max. ${f(Math.max(...s.inverter.efficiency.map(([, y]) => y)))} %`, to: `max. ${f(sp.maxEfficiencyPct)} %` });
      }
    }
    if (price) {
      set("Wechselrichter Grundpreis", s.costs.inverterFixed, round(price, 0), (v) => (next.costs.inverterFixed = v), " €");
      set("Wechselrichter je kW", s.costs.inverterPerKw, 0, (v) => (next.costs.inverterPerKw = v), " €/kW");
    }
  } else if (item.category === "battery") {
    const usable = sp.usableKwh ?? (sp.nominalKwh && sp.dodPct ? (sp.nominalKwh * sp.dodPct) / 100 : sp.nominalKwh);
    if (usable) {
      set("Kapazität (nutzbar)", s.battery.kwh, round(usable, 2), (v) => (next.battery.kwh = v), " kWh");
      // Die nutzbare Kapazität enthält die Entladetiefe schon.
      set("Untere Ladegrenze", s.battery.minSoc, 0, (v) => (next.battery.minSoc = v), " %");
      const power = Math.min(sp.maxChargeKw ?? Infinity, sp.maxDischargeKw ?? Infinity);
      if (Number.isFinite(power) && power > 0) set("Lade- und Entladeleistung", s.battery.cRate, round(power / usable, 2), (v) => (next.battery.cRate = v), " kW je kWh");
      if (price) {
        set("Speicher Grundpreis", s.costs.batteryFixed, 0, (v) => (next.costs.batteryFixed = v), " €");
        set("Speicher je kWh", s.costs.batteryPerKwh, round(price / usable, 0), (v) => (next.costs.batteryPerKwh = v), " €/kWh");
      }
    }
    if (sp.roundTripEffPct) {
      const one = round(Math.sqrt(sp.roundTripEffPct / 100) * 100, 1);
      set("Wirkungsgrad Laden", s.battery.chargeEff, one, (v) => (next.battery.chargeEff = v), " %");
      set("Wirkungsgrad Entladen", s.battery.dischargeEff, one, (v) => (next.battery.dischargeEff = v), " %");
    }
  } else if (item.category === "wind") {
    set("Bezeichnung", s.wind.name, `${item.manufacturer} ${item.model}`, (v) => (next.wind.name = v));
    if (sp.powerCurve && sp.powerCurve.length >= 2) {
      next.wind.powerCurve = sp.powerCurve.map(([x, y]) => [x, y]);
      changes.push({ label: "Leistungskennlinie", from: "bisherige Kurve", to: `Herstellerkurve (${sp.powerCurve.length} Punkte)` });
    }
    if (price) set("Windanlage je Stück", s.costs.windPerUnit, round(price, 0), (v) => (next.costs.windPerUnit = v), " €");
  }
  return { scenario: next, changes };
}

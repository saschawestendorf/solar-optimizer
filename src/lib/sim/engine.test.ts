import { describe, expect, it } from "vitest";
import { interp } from "./curves";
import { defaultScenario, normalizeScenario, WIND_CURVE_MICRO } from "./defaults";
import { economics, evaluate, irr, prepare, pvOutput, simulate } from "./engine";
import { optimize } from "./optimize";
import type { Weather } from "./types";

/** Künstliches Wetterjahr: sinusförmige Tages- und Jahresgänge, konstanter Wind. */
function syntheticWeather(wind = 5): Weather {
  const n = 8760;
  const w: Weather = { lat: 54, lon: 0, year: 2023, ghi: [], dhi: [], t2m: [], ws10: [], wd10: [], ws50: [] };
  for (let i = 0; i < n; i++) {
    const day = Math.floor(i / 24);
    const hour = i % 24;
    const season = 0.5 - 0.5 * Math.cos((2 * Math.PI * (day + 10)) / 365);
    const sun = Math.max(0, Math.sin((Math.PI * (hour + 0.5 - 5)) / 14));
    w.ghi.push(hour >= 5 && hour <= 19 ? sun * (150 + 550 * season) : 0);
    w.dhi.push(null);
    w.t2m.push(2 + 16 * season);
    w.ws10.push(wind);
    w.wd10.push(250);
    w.ws50.push(wind * 1.4);
  }
  return w;
}

describe("Kennlinien", () => {
  it("interpoliert linear und bleibt außerhalb konstant", () => {
    const c: [number, number][] = [[0, 0], [10, 100]];
    expect(interp(c, 5)).toBe(50);
    expect(interp(c, -3)).toBe(0);
    expect(interp(c, 20)).toBe(100);
  });

  it("Mikrowindanlage liefert bei 5 m/s Jahresmittel rund 615 kWh", () => {
    let mean = 0;
    for (let v = 0; v < 30; v += 0.1) {
      const pdf = ((Math.PI * v) / 50) * Math.exp((-Math.PI * v * v) / 100);
      mean += pdf * 0.1 * interp(WIND_CURVE_MICRO, v);
    }
    const kwh = (mean * 8760) / 1000;
    expect(kwh).toBeGreaterThan(540);
    expect(kwh).toBeLessThan(690);
  });
});

function testScenario() {
  const s = defaultScenario();
  s.site.lon = 0;
  s.site.utcOffset = 0;
  s.site.dst = false;
  return s;
}

describe("Energiebilanz", () => {
  const s = testScenario();
  const p = prepare(s, syntheticWeather());

  it("schließt ohne Speicher exakt", () => {
    const pv = pvOutput(p, s, 20);
    const f = simulate(p, s, pv, 1, 0);
    expect(f.pv + f.wind + f.gridImport).toBeCloseTo(f.load + f.gridExport, 6);
    expect(f.batteryCharge).toBe(0);
  });

  it("schließt mit Speicher bis auf Speicherverluste", () => {
    const pv = pvOutput(p, s, 20);
    const f = simulate(p, s, pv, 0, 10);
    const losses = f.pv + f.wind + f.gridImport - f.load - f.gridExport;
    expect(losses).toBeGreaterThan(0);
    expect(losses).toBeLessThan(f.batteryCharge * 0.2 + 10);
    expect(f.batteryDischarge).toBeLessThan(f.batteryCharge);
  });

  it("Speicher senkt den Netzbezug und hält die Ladegrenzen ein", () => {
    const pv = pvOutput(p, s, 20);
    const none = simulate(p, s, pv, 0, 0);
    const some = simulate(p, s, pv, 0, 10, true);
    expect(some.gridImport).toBeLessThan(none.gridImport);
    const cap = 10 * (s.battery.avgCapacity / 100);
    const soc = some.hourly!.soc;
    for (let i = 0; i < soc.length; i += 7) {
      expect(soc[i]).toBeLessThanOrEqual(cap + 1e-3);
      expect(soc[i]).toBeGreaterThanOrEqual(cap * (s.battery.minSoc / 100) - 1e-3);
    }
  });

  it("Wechselrichter begrenzt auf Nennleistung", () => {
    const fixed = structuredClone(s);
    fixed.inverter.mode = "fixed";
    fixed.inverter.fixedKw = 2;
    const pv = pvOutput(p, fixed, 30);
    expect(Math.max(...pv)).toBeLessThanOrEqual(2 + 1e-9);
  });

  it("verteilt Module zuerst auf die ertragreichste Fläche", () => {
    expect(p.surfaces[0].name).toBe("Dach Süd");
    expect(p.surfaces[0].annual).toBeGreaterThan(p.surfaces[1].annual);
  });

  it("Monatswerte summieren sich zum Jahr", () => {
    const e = evaluate(p, s, { panels: 20, batteryKwh: 5, windCount: 1 }, true);
    const m = e.first.monthly!;
    expect(m.pv.reduce((a, b) => a + b, 0)).toBeCloseTo(e.first.pv, 6);
    expect(m.gridImport.reduce((a, b) => a + b, 0)).toBeCloseTo(e.first.gridImport, 6);
  });
});

describe("Wirtschaftlichkeit", () => {
  it("berechnet den internen Zinsfuß", () => {
    expect(irr([-1000, 1100])).toBeCloseTo(0.1, 6);
    expect(irr([-1000, 500, 500, 500])).toBeCloseTo(0.2338, 3);
    expect(irr([-1000, -10])).toBeNull();
  });

  it("ROI entspricht Summe der Überschüsse abzüglich Investition", () => {
    const s = defaultScenario();
    const p = prepare(s, syntheticWeather());
    const e = evaluate(p, s, { panels: 20, batteryKwh: 5, windCount: 0 });
    const total = e.econ.rows.reduce((a, r) => a + r.net, 0);
    expect(e.econ.roi).toBeCloseTo((total - e.econ.capex.total) / e.econ.capex.total, 9);
    expect(e.econ.rows).toHaveLength(s.life.horizon);
    expect(e.econ.rows.at(-1)!.cumulative).toBeCloseTo(total - e.econ.capex.total, 6);
  });

  it("Ersatzbeschaffung fällt im Jahr des Lebensdauerendes an", () => {
    const s = defaultScenario();
    s.life.residual = false;
    const p = prepare(s, syntheticWeather());
    const e = evaluate(p, s, { panels: 20, batteryKwh: 5, windCount: 0 });
    expect(e.econ.rows[14].replacement).toBeGreaterThan(0);
    expect(e.econ.rows[13].replacement).toBe(0);
  });

  it("ohne Anlage keine Kosten und keine Rendite", () => {
    const s = defaultScenario();
    const p = prepare(s, syntheticWeather());
    const zero = { pv: 0, wind: 0, load: 1, gridImport: 1, gridExport: 0, direct: 0, batteryCharge: 0, batteryDischarge: 0, selfConsumption: 0, autarky: 0 };
    const e = economics(s, { panels: 0, batteryKwh: 0, windCount: 0 }, zero, zero);
    expect(e.capex.total).toBe(0);
    expect(e.roi).toBe(0);
    expect(p.n).toBe(8760);
  });
});

describe("Optimierung", () => {
  it("findet das Maximum des Rasters", () => {
    const s = defaultScenario();
    s.optimizer.panels = { min: 0, max: 40, step: 8 };
    s.optimizer.battery = { min: 0, max: 10, step: 5 };
    s.optimizer.wind = { min: 0, max: 1 };
    const p = prepare(s, syntheticWeather());
    const r = optimize(p, s);
    expect(r.evaluated).toBe(6 * 3 * 2);
    expect(r.best).not.toBeNull();
    const flat = r.grid.flat(2).filter((v): v is number => v !== null);
    expect(r.best!.score).toBeCloseTo(Math.max(...flat), 9);
    const check = evaluate(p, s, r.best!.sizes);
    expect(check.econ.roi).toBeCloseTo(r.best!.roi, 9);
  });
});

describe("Optimierungsziele und Bedingungen", () => {
  const base = () => {
    const s = defaultScenario();
    s.optimizer.panels = { min: 0, max: 40, step: 4 };
    s.optimizer.battery = { min: 0, max: 15, step: 5 };
    s.optimizer.wind = { min: 0, max: 0 };
    return s;
  };

  it("optimiert ROI annualisiert (= interner Zinsfuß) und liest irr als roi", () => {
    const s = base();
    s.optimizer.objective = "roi";
    const p = prepare(s, syntheticWeather());
    const r = optimize(p, s);
    expect(r.best!.score).toBeCloseTo(r.best!.irr!, 12);
    expect(Math.max(...r.top.map((c) => c.irr ?? -1))).toBeCloseTo(r.best!.irr!, 12);
    const legacy = normalizeScenario({ ...s, optimizer: { ...s.optimizer, objective: "irr" } });
    expect(legacy.optimizer.objective).toBe("roi");
  });

  it("findet die günstigste Anlage mit Mindestautarkie", () => {
    const s = base();
    s.optimizer.objective = "minCapex";
    s.optimizer.constraints.minAutarky = 50;
    const p = prepare(s, syntheticWeather());
    const r = optimize(p, s);
    expect(r.best).not.toBeNull();
    expect(r.best!.autarky).toBeGreaterThanOrEqual(0.5);
    // Keine billigere Auslegung im Raster erreicht die 50 %.
    for (const panels of [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40]) {
      for (const batteryKwh of [0, 5, 10, 15]) {
        const e = evaluate(p, s, { panels, batteryKwh, windCount: 0 });
        if (e.econ.capex.total > 0 && e.econ.capex.total < r.best!.capex - 1e-6) expect(e.first.autarky).toBeLessThan(0.5);
      }
    }
  });

  it("maximiert Autarkie und nimmt bei Gleichstand die günstigere Anlage", () => {
    const s = base();
    s.optimizer.objective = "autarky";
    const p = prepare(s, syntheticWeather());
    const r = optimize(p, s);
    const best = Math.max(...r.top.map((c) => c.autarky));
    expect(r.best!.autarky).toBeCloseTo(best, 9);
    const tied = r.top.filter((c) => Math.abs(c.autarky - best) < 1e-9);
    expect(r.best!.capex).toBe(Math.min(...tied.map((c) => c.capex)));
  });

  it("hält Budget und Mindesteigenverbrauch ein und meldet, wenn nichts passt", () => {
    const s = base();
    s.optimizer.objective = "autarky";
    s.optimizer.constraints = { minAutarky: 0, minSelfConsumption: 40, maxCapex: 12000 };
    const p = prepare(s, syntheticWeather());
    const r = optimize(p, s);
    for (const c of r.top) {
      expect(c.capex).toBeLessThanOrEqual(12000);
      expect(c.selfConsumption).toBeGreaterThanOrEqual(0.4);
    }
    s.optimizer.constraints = { minAutarky: 99.9, minSelfConsumption: 0, maxCapex: 1000 };
    const none = optimize(p, s);
    expect(none.best).toBeNull();
    expect(none.feasibleCount).toBe(0);
  });
});

describe("Import", () => {
  it("ergänzt fehlende Werte und verwirft Unsinn", () => {
    const s = normalizeScenario({ name: "Test", pv: { panels: "viele", panelWp: 500 }, wind: { refHeight: 80 } });
    expect(s.name).toBe("Test");
    expect(s.pv.panelWp).toBe(500);
    expect(s.pv.panels).toBe(defaultScenario().pv.panels);
    expect(s.wind.refHeight).toBe(10);
    expect(s.household.appliances.length).toBeGreaterThan(0);
  });
});

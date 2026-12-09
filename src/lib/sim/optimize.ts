import { economics, endOfLifeFactor, maxPanels, pvOutput, simulate, type Prepared } from "./engine";
import type { Economics, Flows, Objective, Scenario, Sizes } from "./types";

export interface Candidate {
  sizes: Sizes;
  score: number;
  roi: number;
  npv: number;
  irr: number | null;
  payback: number | null;
  capex: number;
  autarky: number;
  selfConsumption: number;
}

export interface OptimizeResult {
  objective: Objective;
  best: Candidate | null;
  top: Candidate[];
  panelAxis: number[];
  batteryAxis: number[];
  windAxis: number[];
  /** Zielwert je Windanlagenzahl, Modulzahl und Speichergröße; null = nicht bewertbar. */
  grid: (number | null)[][][];
  evaluated: number;
  durationMs: number;
}

function axis(min: number, max: number, step: number): number[] {
  const out: number[] = [];
  const lo = Math.max(0, Math.min(min, max));
  const hi = Math.max(min, max);
  const st = step > 0 ? step : 1;
  for (let v = lo; v <= hi + 1e-9 && out.length < 400; v += st) out.push(Math.round(v * 1000) / 1000);
  return out;
}

function scoreOf(objective: Objective, e: Economics): number | null {
  if (e.capex.total <= 0) return null;
  if (objective === "npv") return e.npv;
  if (objective === "irr") return e.irr;
  return e.roi;
}

/** Vollständige Rastersuche über Modulzahl, Speichergröße und Zahl der Windanlagen. */
export function optimize(p: Prepared, s: Scenario, onProgress?: (done: number, total: number) => void): OptimizeResult {
  const started = Date.now();
  const o = s.optimizer;
  const limit = maxPanels(p);
  const panelAxis = [...new Set(axis(o.panels.min, o.panels.max, o.panels.step).map((v) => Math.min(Math.round(v), limit)))];
  const batteryAxis = axis(o.battery.min, o.battery.max, o.battery.step);
  const windAxis = axis(Math.round(o.wind.min), Math.round(o.wind.max), 1);
  const total = panelAxis.length * batteryAxis.length * windAxis.length;
  const aging = endOfLifeFactor(s);

  const grid: (number | null)[][][] = windAxis.map(() => panelAxis.map(() => batteryAxis.map(() => null)));
  const all: Candidate[] = [];
  let done = 0;

  for (let pi = 0; pi < panelAxis.length; pi++) {
    const panels = panelAxis[pi];
    const pvFirst = pvOutput(p, s, panels, 1);
    const pvLast = pvOutput(p, s, panels, aging);
    for (let wi = 0; wi < windAxis.length; wi++) {
      for (let bi = 0; bi < batteryAxis.length; bi++) {
        const sizes: Sizes = { panels, batteryKwh: batteryAxis[bi], windCount: windAxis[wi] };
        const first: Flows = simulate(p, s, pvFirst, sizes.windCount, sizes.batteryKwh);
        const last: Flows = simulate(p, s, pvLast, sizes.windCount, sizes.batteryKwh);
        const econ = economics(s, sizes, first, last);
        const score = scoreOf(o.objective, econ);
        grid[wi][pi][bi] = score;
        if (score !== null && Number.isFinite(score)) {
          all.push({
            sizes,
            score,
            roi: econ.roi,
            npv: econ.npv,
            irr: econ.irr,
            payback: econ.payback,
            capex: econ.capex.total,
            autarky: first.autarky,
            selfConsumption: first.selfConsumption,
          });
        }
        done++;
      }
      onProgress?.(done, total);
    }
  }

  all.sort((a, b) => b.score - a.score);
  return {
    objective: o.objective,
    best: all[0] ?? null,
    top: all.slice(0, 15),
    panelAxis,
    batteryAxis,
    windAxis,
    grid,
    evaluated: done,
    durationMs: Date.now() - started,
  };
}

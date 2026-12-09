import type { XY } from "./types";

/** Lineare Interpolation auf einer Kennlinie, außerhalb der Stützpunkte konstant. */
export function interp(curve: XY, x: number): number {
  const n = curve.length;
  if (n === 0) return 0;
  if (x <= curve[0][0]) return curve[0][1];
  if (x >= curve[n - 1][0]) return curve[n - 1][1];
  for (let i = 1; i < n; i++) {
    const [x1, y1] = curve[i];
    if (x <= x1) {
      const [x0, y0] = curve[i - 1];
      const span = x1 - x0;
      return span <= 0 ? y1 : y0 + ((y1 - y0) * (x - x0)) / span;
    }
  }
  return curve[n - 1][1];
}

export function sortXY(curve: XY): XY {
  return [...curve].sort((a, b) => a[0] - b[0]);
}

export function sum(values: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < values.length; i++) s += values[i];
  return s;
}

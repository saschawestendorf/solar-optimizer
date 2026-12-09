"use client";

import { useRef, useState, type ReactNode } from "react";
import { niceMax } from "./CurveEditors";
import { fmt } from "./ui";


export interface Series {
  name: string;
  color: string;
  values: ArrayLike<number>;
}

function Legend({ items }: { items: { name: string; color: string; line?: boolean }[] }) {
  if (items.length < 2) return null;
  return (
    <div className="mb-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      {items.map((s) => (
        <span key={s.name} className="inline-flex items-center gap-1.5">
          <span
            aria-hidden
            className="inline-block"
            style={{ width: 12, height: s.line ? 2 : 10, borderRadius: s.line ? 1 : 2, background: s.color }}
          />
          {s.name}
        </span>
      ))}
    </div>
  );
}

function Readout({ children }: { children: ReactNode }) {
  return <div className="tabular mb-1 min-h-5 text-xs text-muted">{children}</div>;
}

function Axis({ max, min = 0, left, top, plotH, W }: { max: number; min?: number; left: number; top: number; plotH: number; W: number }) {
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const stepSize = (max - min) / 4;
  const digits = Number.isInteger(stepSize) ? 0 : Number.isInteger(stepSize * 10) ? 1 : 2;
  return (
    <>
      {ticks.map((t) => {
        const y = top + plotH * (1 - t);
        const value = min + (max - min) * t;
        return (
          <g key={t}>
            <line x1={left} x2={W} y1={y} y2={y} stroke="var(--line)" strokeWidth={1} />
            <text x={left - 6} y={y + 4} textAnchor="end" fontSize={11} fill="var(--muted)">
              {fmt(value, digits)}
            </text>
          </g>
        );
      })}
    </>
  );
}

/** Gestapelte Balken je Kategorie, optional mit einer Linie auf derselben Achse. */
export function StackedBars({
  categories,
  series,
  line,
  unit,
  digits = 0,
  height = 240,
  width: W = 720,
}: {
  categories: string[];
  series: Series[];
  line?: Series;
  unit: string;
  digits?: number;
  height?: number;
  /** Breite des Zeichenbereichs; 1200 für Diagramme über die ganze Seitenbreite. */
  width?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const n = categories.length;
  const left = 52;
  const top = 8;
  const bottom = 22;
  const plotH = height - top - bottom;
  const band = (W - left) / n;
  const barW = Math.max(2, Math.min(44, band - 4));
  let peak = 0;
  for (let i = 0; i < n; i++) {
    let total = 0;
    for (const s of series) total += Math.max(0, s.values[i]);
    peak = Math.max(peak, total, line ? line.values[i] : 0);
  }
  const max = niceMax(peak * 1.05, 1e-6);
  const sy = (v: number) => top + plotH * (1 - v / max);
  const every = Math.ceil(n / 13);

  return (
    <div>
      <Legend items={[...series, ...(line ? [{ ...line, line: true }] : [])]} />
      <Readout>
        {hover !== null ? (
          <>
            <span className="font-medium text-ink">{categories[hover]}</span>
            {[...series, ...(line ? [line] : [])].map((s) => (
              <span key={s.name}>
                {" · "}
                {s.name} {fmt(s.values[hover], digits)} {unit}
              </span>
            ))}
          </>
        ) : (
          `Werte in ${unit}`
        )}
      </Readout>
      <svg viewBox={`0 0 ${W} ${height}`} className="w-full" role="img" aria-label={`Balkendiagramm in ${unit}`} onPointerLeave={() => setHover(null)}>
        <Axis max={max} left={left} top={top} plotH={plotH} W={W} />
        {categories.map((c, i) => {
          const x = left + i * band + (band - barW) / 2;
          let acc = 0;
          return (
            <g key={i} opacity={hover === null || hover === i ? 1 : 0.55}>
              {series.map((s, k) => {
                const v = Math.max(0, s.values[i]);
                const y1 = sy(acc + v);
                const h = sy(acc) - y1;
                acc += v;
                if (h < 0.5) return null;
                const gap = k > 0 && h > 3 ? 2 : 0;
                return <rect key={s.name} x={x} y={y1} width={barW} height={Math.max(0.5, h - gap)} rx={Math.min(3, barW / 4)} fill={s.color} />;
              })}
              {i % every === 0 && (
                <text x={left + i * band + band / 2} y={height - 6} textAnchor="middle" fontSize={11} fill="var(--muted)">
                  {c}
                </text>
              )}
              <rect x={left + i * band} y={top} width={band} height={plotH} fill="transparent" onPointerEnter={() => setHover(i)} />
            </g>
          );
        })}
        {line && (
          <>
            <path
              d={categories.map((_, i) => `${i === 0 ? "M" : "L"}${left + i * band + band / 2},${sy(line.values[i])}`).join(" ")}
              fill="none"
              stroke={line.color}
              strokeWidth={2}
              pointerEvents="none"
            />
            {n <= 31 &&
              categories.map((_, i) => (
                <circle key={i} cx={left + i * band + band / 2} cy={sy(line.values[i])} r={3.5} fill={line.color} stroke="var(--surface)" strokeWidth={2} pointerEvents="none" />
              ))}
          </>
        )}
      </svg>
    </div>
  );
}

/** Liniendiagramm mit Fadenkreuz. Alle Reihen teilen sich eine Achse. */
export function LineChart({
  series,
  label,
  unit,
  digits = 1,
  height = 220,
  tickEvery,
  zeroLine,
  width: W = 720,
}: {
  series: Series[];
  /** Beschriftung eines Punktes auf der x-Achse. */
  label: (i: number) => string;
  unit: string;
  digits?: number;
  height?: number;
  tickEvery: number;
  zeroLine?: boolean;
  width?: number;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const n = series[0]?.values.length ?? 0;
  const left = 58;
  const right = 8;
  const top = 8;
  const bottom = 22;
  const plotW = W - left - right;
  const plotH = height - top - bottom;
  let hi = 0;
  let lo = 0;
  for (const s of series) {
    for (let i = 0; i < n; i++) {
      hi = Math.max(hi, s.values[i]);
      lo = Math.min(lo, s.values[i]);
    }
  }
  const max = niceMax(hi * 1.05, 1e-6);
  const min = lo < 0 ? -niceMax(-lo * 1.05, 1e-6) : 0;
  const sx = (i: number) => left + (n > 1 ? (i / (n - 1)) * plotW : plotW / 2);
  const sy = (v: number) => top + plotH * (1 - (v - min) / (max - min));

  return (
    <div>
      <Legend items={series.map((s) => ({ ...s, line: true }))} />
      <Readout>
        {hover !== null ? (
          <>
            <span className="font-medium text-ink">{label(hover)}</span>
            {series.map((s) => (
              <span key={s.name}>
                {" · "}
                {s.name} {fmt(s.values[hover], digits)} {unit}
              </span>
            ))}
          </>
        ) : (
          `Werte in ${unit}`
        )}
      </Readout>
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${height}`}
        className="w-full"
        role="img"
        aria-label={`Liniendiagramm in ${unit}`}
        onPointerMove={(e) => {
          if (!ref.current || n === 0) return;
          const r = ref.current.getBoundingClientRect();
          const x = ((e.clientX - r.left) / r.width) * W;
          setHover(Math.min(n - 1, Math.max(0, Math.round(((x - left) / plotW) * (n - 1)))));
        }}
        onPointerLeave={() => setHover(null)}
      >
        <Axis max={max} min={min} left={left} top={top} plotH={plotH} W={W - right} />
        {zeroLine && min < 0 && <line x1={left} x2={W - right} y1={sy(0)} y2={sy(0)} stroke="var(--muted)" strokeWidth={1} />}
        {Array.from({ length: Math.floor((n - 1) / tickEvery) + 1 }, (_, k) => k * tickEvery).map((i) => (
          <text key={i} x={sx(i)} y={height - 6} textAnchor="middle" fontSize={11} fill="var(--muted)">
            {label(i)}
          </text>
        ))}
        {series.map((s) => {
          let d = "";
          for (let i = 0; i < n; i++) d += `${i === 0 ? "M" : "L"}${sx(i).toFixed(1)},${sy(s.values[i]).toFixed(1)}`;
          return <path key={s.name} d={d} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />;
        })}
        {hover !== null && (
          <>
            <line x1={sx(hover)} x2={sx(hover)} y1={top} y2={top + plotH} stroke="var(--muted)" strokeWidth={1} />
            {series.map((s) => (
              <circle key={s.name} cx={sx(hover)} cy={sy(s.values[hover])} r={4} fill={s.color} stroke="var(--surface)" strokeWidth={2} />
            ))}
          </>
        )}
      </svg>
    </div>
  );
}

/** Raster mit einfarbiger Skala: niedrige Werte treten zurück, hohe treten hervor. */
export function Heatmap({
  xValues,
  yValues,
  values,
  xLabel,
  yLabel,
  format,
  marked,
  onPick,
  width: W = 1200,
}: {
  xValues: number[];
  yValues: number[];
  /** values[y][x], null = nicht bewertbar. */
  values: (number | null)[][];
  xLabel: string;
  yLabel: string;
  format: (v: number) => string;
  marked?: { x: number; y: number } | null;
  onPick?: (x: number, y: number) => void;
  width?: number;
}) {
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const flat = values.flat().filter((v): v is number => v !== null && Number.isFinite(v));
  const sorted = [...flat].sort((a, b) => a - b);
  const lowest = sorted[0];
  // Skala beginnt beim unteren Fünftel, damit einzelne Ausreißer die Unterschiede oben nicht verdecken.
  const lo = sorted[Math.floor(sorted.length * 0.2)] ?? 0;
  const hi = sorted[sorted.length - 1] ?? 0;
  const left = 58;
  const bottom = 34;
  const top = 20;
  const cellW = (W - left) / Math.max(1, xValues.length);
  const cellH = Math.max(14, Math.min(30, 300 / Math.max(1, yValues.length)));
  const height = top + cellH * yValues.length + bottom;
  const everyX = Math.ceil(xValues.length / 16);
  const everyY = Math.ceil(yValues.length / 12);
  const mix = (v: number) => (hi > lo ? Math.round(Math.min(1, Math.max(0, (v - lo) / (hi - lo))) * 100) : 100);
  const hv = hover ? values[hover.y]?.[hover.x] : null;

  return (
    <div>
      <Readout>
        {hover ? (
          <>
            <span className="font-medium text-ink">
              {xLabel} {fmt(xValues[hover.x], 1)} · {yLabel} {fmt(yValues[hover.y], 1)}
            </span>
            {" · "}
            {hv === null || hv === undefined ? "nicht bewertbar" : format(hv)}
          </>
        ) : (
          `Blass = niedrig (ab ${flat.length ? format(lowest) : "–"}), kräftig = hoch (bis ${flat.length ? format(hi) : "–"}). Klick übernimmt die Auslegung.`
        )}
      </Readout>
      <svg viewBox={`0 0 ${W} ${height}`} className="w-full" role="img" aria-label={`Raster ${xLabel} gegen ${yLabel}`} onPointerLeave={() => setHover(null)}>
        {yValues.map((yv, yi) => {
          const row = yValues.length - 1 - yi;
          const y = top + row * cellH;
          return (
            <g key={yi}>
              {yi % everyY === 0 && (
                <text x={left - 6} y={y + cellH / 2 + 4} textAnchor="end" fontSize={11} fill="var(--muted)">
                  {fmt(yv, yv % 1 === 0 ? 0 : 1)}
                </text>
              )}
              {xValues.map((_, xi) => {
                const v = values[yi]?.[xi];
                const isMarked = marked?.x === xi && marked?.y === yi;
                return (
                  <rect
                    key={xi}
                    x={left + xi * cellW + 1}
                    y={y + 1}
                    width={Math.max(1, cellW - 2)}
                    height={cellH - 2}
                    rx={2}
                    fill={v === null || v === undefined ? "var(--sunken)" : `color-mix(in oklab, var(--heat-hi) ${mix(v)}%, var(--heat-lo))`}
                    stroke={isMarked ? "var(--ink)" : hover?.x === xi && hover?.y === yi ? "var(--muted)" : "none"}
                    strokeWidth={2}
                    style={{ cursor: onPick ? "pointer" : "default" }}
                    onPointerEnter={() => setHover({ x: xi, y: yi })}
                    onClick={() => onPick?.(xi, yi)}
                  />
                );
              })}
            </g>
          );
        })}
        {xValues.map((xv, xi) =>
          xi % everyX === 0 ? (
            <text key={xi} x={left + xi * cellW + cellW / 2} y={height - bottom + 14} textAnchor="middle" fontSize={11} fill="var(--muted)">
              {fmt(xv, xv % 1 === 0 ? 0 : 1)}
            </text>
          ) : null,
        )}
        <text x={left + (W - left) / 2} y={height - 4} textAnchor="middle" fontSize={11} fill="var(--muted)">
          {xLabel}
        </text>
        <text x={4} y={11} fontSize={11} fill="var(--muted)">
          {yLabel}
        </text>
      </svg>
    </div>
  );
}

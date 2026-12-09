"use client";

import { useRef, useState, type PointerEvent } from "react";
import type { XY } from "@/lib/sim/types";
import { fmt, NumberField } from "./ui";

const W = 600;

/** Runde Obergrenze für eine Achse. */
export function niceMax(value: number, floor = 1): number {
  const v = Math.max(value, floor);
  const pow = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow;
}

function svgPoint(svg: SVGSVGElement, e: PointerEvent | React.MouseEvent, height: number) {
  const r = svg.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * height };
}

/**
 * Balkenkurve zum Ziehen: je Stunde, Monat oder Richtung ein Balken.
 * Ziehen über mehrere Balken malt die Kurve in einem Zug.
 */
export function BarCurve({
  values,
  onChange,
  labels,
  unit,
  step = 1,
  minScale = 1,
  color = "var(--accent)",
  digits = 0,
  height = 150,
}: {
  values: number[];
  onChange: (v: number[]) => void;
  labels?: string[];
  unit: string;
  step?: number;
  /** Kleinste Obergrenze der Achse. */
  minScale?: number;
  color?: string;
  digits?: number;
  height?: number;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const drag = useRef<{ scale: number; last: number; values: number[] } | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const n = values.length;
  const liveScale = niceMax(Math.max(...values) * 1.25, minScale);
  const scale = drag.current?.scale ?? liveScale;
  const left = 44;
  const bottom = 20;
  const top = 8;
  const plotH = height - top - bottom;
  const barW = (W - left - 4) / n;

  function apply(e: PointerEvent<SVGSVGElement>) {
    if (!ref.current || !drag.current) return;
    const p = svgPoint(ref.current, e, height);
    const index = Math.min(n - 1, Math.max(0, Math.floor((p.x - left) / barW)));
    const raw = (1 - (p.y - top) / plotH) * drag.current.scale;
    const value = Math.min(drag.current.scale, Math.max(0, Math.round(raw / step) * step));
    // Arbeitskopie im Zug fortschreiben, damit schnelle Bewegungen keine Balken auslassen.
    const next = [...drag.current.values];
    const from = Math.min(drag.current.last, index);
    const to = Math.max(drag.current.last, index);
    for (let i = from; i <= to; i++) next[i] = Number(value.toFixed(6));
    drag.current.last = index;
    drag.current.values = next;
    setHover(index);
    onChange(next);
  }

  const label = (i: number) => labels?.[i] ?? `${i} Uhr`;
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs text-muted">
        <span className="tabular">
          {hover !== null ? `${label(hover)}: ${fmt(values[hover], digits)} ${unit}` : "Balken ziehen, um die Kurve zu ändern"}
        </span>
        <button type="button" className="underline" onClick={() => setTable((t) => !t)}>
          {table ? "Werte ausblenden" : "Werte eingeben"}
        </button>
      </div>
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${height}`}
        className="w-full touch-none select-none"
        style={{ cursor: "ns-resize" }}
        role="img"
        aria-label={`Kurve mit ${n} Werten in ${unit}`}
        onPointerDown={(e) => {
          if (!ref.current) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const p = svgPoint(ref.current, e, height);
          const index = Math.min(n - 1, Math.max(0, Math.floor((p.x - left) / barW)));
          drag.current = { scale: liveScale, last: index, values: [...values] };
          apply(e);
        }}
        onPointerMove={(e) => {
          if (drag.current) apply(e);
          else if (ref.current) {
            const p = svgPoint(ref.current, e, height);
            const index = Math.floor((p.x - left) / barW);
            setHover(index >= 0 && index < n ? index : null);
          }
        }}
        onPointerUp={() => {
          drag.current = null;
          setHover(null);
        }}
        onPointerLeave={() => {
          if (!drag.current) setHover(null);
        }}
      >
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <line x1={left} x2={W} y1={top + plotH * (1 - t)} y2={top + plotH * (1 - t)} stroke="var(--line)" strokeWidth={1} />
            <text x={left - 6} y={top + plotH * (1 - t) + 4} textAnchor="end" fontSize={11} fill="var(--muted)">
              {fmt(scale * t, scale < 10 ? 1 : 0)}
            </text>
          </g>
        ))}
        {values.map((v, i) => {
          const h = Math.max(0, (Math.min(v, scale) / scale) * plotH);
          return (
            <rect
              key={i}
              x={left + i * barW + 1}
              y={top + plotH - h}
              width={Math.max(1, barW - 2)}
              height={h}
              rx={Math.min(3, barW / 4)}
              fill={color}
              opacity={hover === null || hover === i ? 1 : 0.6}
            />
          );
        })}
        {values.map((_, i) => {
          const every = n > 12 ? 3 : 1;
          if (i % every !== 0) return null;
          return (
            <text key={i} x={left + i * barW + barW / 2} y={height - 5} textAnchor="middle" fontSize={11} fill="var(--muted)">
              {labels?.[i] ?? i}
            </text>
          );
        })}
      </svg>
      {table && (
        <div className="mt-2 grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-8">
          {values.map((v, i) => (
            <label key={i} className="block text-xs text-muted">
              {label(i)}
              <NumberField
                compact
                label={label(i)}
                value={v}
                step={step}
                min={0}
                onChange={(x) => {
                  const next = [...values];
                  next[i] = x;
                  onChange(next);
                }}
              />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Kennlinie aus Stützpunkten. Punkte ziehen, Doppelklick auf die Fläche fügt einen Punkt hinzu,
 * Doppelklick auf einen Punkt entfernt ihn.
 */
export function XYCurve({
  points,
  onChange,
  xMin,
  xMax,
  yMax,
  xUnit,
  yUnit,
  xStep = 1,
  yStep = 1,
  color = "var(--accent)",
  height = 220,
}: {
  points: XY;
  onChange: (p: XY) => void;
  xMin: number;
  xMax: number;
  yMax: number;
  xUnit: string;
  yUnit: string;
  xStep?: number;
  yStep?: number;
  color?: string;
  height?: number;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const drag = useRef<number | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const left = 48;
  const right = 12;
  const top = 10;
  const bottom = 26;
  const plotW = W - left - right;
  const plotH = height - top - bottom;
  const sx = (x: number) => left + ((x - xMin) / (xMax - xMin)) * plotW;
  const sy = (y: number) => top + (1 - Math.min(y, yMax) / yMax) * plotH;
  const snap = (v: number, step: number) => Number((Math.round(v / step) * step).toFixed(6));
  const digitsOf = (step: number) => (step >= 1 ? 0 : step >= 0.1 ? 1 : 2);

  function toData(e: PointerEvent | React.MouseEvent) {
    const p = svgPoint(ref.current!, e, height);
    const x = xMin + ((p.x - left) / plotW) * (xMax - xMin);
    const y = (1 - (p.y - top) / plotH) * yMax;
    return { x: Math.min(xMax, Math.max(xMin, snap(x, xStep))), y: Math.min(yMax, Math.max(0, snap(y, yStep))) };
  }

  function move(e: PointerEvent<SVGSVGElement>) {
    const i = drag.current;
    if (i === null || !ref.current) return;
    const d = toData(e);
    const lo = i > 0 ? points[i - 1][0] + xStep : xMin;
    const hi = i < points.length - 1 ? points[i + 1][0] - xStep : xMax;
    const next = points.map((p) => [...p] as [number, number]);
    next[i] = [Math.min(hi, Math.max(lo, d.x)), d.y];
    onChange(next);
  }

  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${sx(p[0])},${sy(p[1])}`).join(" ");
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const tickDigits = (range: number) => (Number.isInteger(range / 4) ? 0 : Number.isInteger((range / 4) * 10) ? 1 : 2);
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2 text-xs text-muted">
        <span className="tabular">
          {active !== null && points[active]
            ? `${fmt(points[active][0], digitsOf(xStep))} ${xUnit} → ${fmt(points[active][1], digitsOf(yStep))} ${yUnit}`
            : "Punkte ziehen · Doppelklick fügt einen Punkt hinzu oder entfernt ihn"}
        </span>
        <button type="button" className="shrink-0 underline" onClick={() => setTable((t) => !t)}>
          {table ? "Werte ausblenden" : "Werte eingeben"}
        </button>
      </div>
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${height}`}
        className="w-full touch-none select-none"
        role="img"
        aria-label={`Kennlinie ${xUnit} zu ${yUnit}`}
        onPointerMove={move}
        onPointerUp={() => {
          drag.current = null;
        }}
        onDoubleClick={(e) => {
          if (!ref.current || points.length >= 40) return;
          const d = toData(e);
          if (points.some((p) => Math.abs(p[0] - d.x) < xStep / 2)) return;
          onChange([...points, [d.x, d.y] as [number, number]].sort((a, b) => a[0] - b[0]));
        }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={left} x2={W - right} y1={top + plotH * (1 - t)} y2={top + plotH * (1 - t)} stroke="var(--line)" strokeWidth={1} />
            <text x={left - 6} y={top + plotH * (1 - t) + 4} textAnchor="end" fontSize={11} fill="var(--muted)">
              {fmt(yMax * t, tickDigits(yMax))}
            </text>
            <text x={left + plotW * t} y={height - 8} textAnchor="middle" fontSize={11} fill="var(--muted)">
              {fmt(xMin + (xMax - xMin) * t, tickDigits(xMax - xMin))}
            </text>
          </g>
        ))}
        <text x={W - right} y={height - 8} textAnchor="end" fontSize={11} fill="var(--muted)" dy={-14}>
          {xUnit}
        </text>
        <text x={left + 4} y={top + 10} fontSize={11} fill="var(--muted)">
          {yUnit}
        </text>
        <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
        {points.map((p, i) => (
          <g key={i}>
            <circle
              cx={sx(p[0])}
              cy={sy(p[1])}
              r={14}
              fill="transparent"
              style={{ cursor: "grab" }}
              onPointerDown={(e) => {
                e.stopPropagation();
                ref.current?.setPointerCapture(e.pointerId);
                drag.current = i;
                setActive(i);
              }}
              onPointerEnter={() => setActive(i)}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (points.length > 2) {
                  onChange(points.filter((_, k) => k !== i));
                  setActive(null);
                }
              }}
            />
            <circle cx={sx(p[0])} cy={sy(p[1])} r={active === i ? 6 : 5} fill={color} stroke="var(--surface)" strokeWidth={2} pointerEvents="none" />
          </g>
        ))}
      </svg>
      {table && (
        <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
          {points.map((p, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <NumberField
                compact
                label={`Punkt ${i + 1} ${xUnit}`}
                value={p[0]}
                unit={xUnit}
                step={xStep}
                onChange={(x) => onChange(points.map((q, k) => (k === i ? [x, q[1]] : q) as [number, number]).sort((a, b) => a[0] - b[0]))}
              />
              <NumberField
                compact
                label={`Punkt ${i + 1} ${yUnit}`}
                value={p[1]}
                unit={yUnit}
                step={yStep}
                min={0}
                onChange={(y) => onChange(points.map((q, k) => (k === i ? [q[0], y] : q) as [number, number]))}
              />
              <button
                type="button"
                className="h-9 shrink-0 rounded-lg border border-line px-2 text-sm text-muted hover:bg-sunken disabled:opacity-40"
                disabled={points.length <= 2}
                aria-label={`Punkt ${i + 1} entfernen`}
                onClick={() => onChange(points.filter((_, k) => k !== i))}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

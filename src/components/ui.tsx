"use client";

import { useEffect, useState, type ReactNode } from "react";

const numberFormat = new Map<number, Intl.NumberFormat>();

/** Zahl in deutscher Schreibweise. */
export function fmt(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "–";
  let f = numberFormat.get(digits);
  if (!f) {
    f = new Intl.NumberFormat("de-DE", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    numberFormat.set(digits, f);
  }
  return f.format(value);
}

export const euro = (v: number | null | undefined) => `${fmt(v)} €`;
export const pct = (v: number | null | undefined, digits = 0) =>
  v === null || v === undefined ? "–" : `${fmt(v * 100, digits)} %`;

export function Card({ title, hint, children, actions }: { title?: string; hint?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-surface p-4 sm:p-5">
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            {title && <h2 className="text-base font-semibold">{title}</h2>}
            {hint && <p className="mt-0.5 max-w-prose text-sm text-muted">{hint}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Button({
  children,
  onClick,
  variant = "secondary",
  disabled,
  type = "button",
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  disabled?: boolean;
  type?: "button" | "submit";
  title?: string;
}) {
  const styles = {
    primary: "bg-accent text-accent-ink hover:opacity-90 border-transparent",
    secondary: "bg-surface text-ink hover:bg-sunken border-line",
    ghost: "bg-transparent text-ink hover:bg-sunken border-transparent",
    danger: "bg-transparent text-bad hover:bg-sunken border-line",
  }[variant];
  return (
    <button
      type={type}
      title={title}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${styles}`}
    >
      {children}
    </button>
  );
}

/** Zahlenfeld mit Einheit. Tippen bleibt möglich, auch wenn der Zwischenstand keine Zahl ist. */
export function NumberField({
  label,
  value,
  onChange,
  unit,
  step = 1,
  min,
  max,
  hint,
  compact,
}: {
  label?: string;
  value: number;
  onChange: (v: number) => void;
  unit?: string;
  step?: number;
  min?: number;
  max?: number;
  hint?: string;
  compact?: boolean;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    setText((current) => (Number(current.replace(",", ".")) === value ? current : String(value)));
  }, [value]);

  const input = (
    <span className="flex h-9 items-center rounded-lg border border-line bg-surface focus-within:border-accent">
      <input
        type="number"
        inputMode="decimal"
        className="h-full w-full min-w-0 rounded-lg bg-transparent px-2.5 text-sm outline-none"
        value={text}
        step={step}
        min={min}
        max={max}
        aria-label={label}
        onChange={(e) => {
          setText(e.target.value);
          const v = Number(e.target.value.replace(",", "."));
          if (e.target.value !== "" && Number.isFinite(v)) {
            onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v)));
          }
        }}
        onBlur={() => setText(String(value))}
      />
      {unit && <span className="shrink-0 pr-2.5 text-xs text-muted">{unit}</span>}
    </span>
  );
  if (compact || !label) return input;
  return (
    <label className="block">
      <span className="mb-1 block text-sm text-muted">{label}</span>
      {input}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function TextField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm text-muted">{label}</span>
      <input
        className="h-9 w-full rounded-lg border border-line bg-surface px-2.5 text-sm outline-none focus:border-accent"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
      <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export function Select<T extends string | number>({
  label,
  value,
  onChange,
  options,
}: {
  label?: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  const select = (
    <select
      className="h-9 w-full rounded-lg border border-line bg-surface px-2 text-sm outline-none focus:border-accent"
      value={String(value)}
      aria-label={label}
      onChange={(e) => onChange(options.find((o) => String(o.value) === e.target.value)!.value)}
    >
      {options.map((o) => (
        <option key={String(o.value)} value={String(o.value)}>
          {o.label}
        </option>
      ))}
    </select>
  );
  if (!label) return select;
  return (
    <label className="block">
      <span className="mb-1 block text-sm text-muted">{label}</span>
      {select}
    </label>
  );
}

export function Grid({ children, cols = 4 }: { children: ReactNode; cols?: 2 | 3 | 4 }) {
  const c = { 2: "sm:grid-cols-2", 3: "sm:grid-cols-2 lg:grid-cols-3", 4: "sm:grid-cols-2 lg:grid-cols-4" }[cols];
  return <div className={`grid grid-cols-1 gap-3 ${c}`}>{children}</div>;
}

export function Stat({ label, value, sub, big }: { label: string; value: string; sub?: string; big?: boolean }) {
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2.5">
      <div className="text-xs text-muted">{label}</div>
      <div className={`tabular font-semibold ${big ? "text-3xl" : "text-lg"}`}>{value}</div>
      {sub && <div className="text-xs text-muted">{sub}</div>}
    </div>
  );
}

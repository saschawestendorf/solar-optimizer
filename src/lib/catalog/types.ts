export const CATEGORIES = ["module", "inverter", "battery", "wind", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABEL: Record<Category, string> = {
  module: "Module",
  inverter: "Wechselrichter",
  battery: "Speicher",
  wind: "Kleinwind",
  other: "Zubehör",
};

export interface ModuleSpecs {
  wp?: number;
  efficiencyPct?: number;
  cellType?: string;
  bifacial?: boolean;
  glassGlass?: boolean;
  lengthMm?: number;
  widthMm?: number;
  weightKg?: number;
  tempCoeffPmaxPctPerK?: number;
  nmotC?: number;
  firstYearDegradationPct?: number;
  annualDegradationPct?: number;
  productWarrantyYears?: number;
  performanceWarrantyYears?: number;
  performanceWarrantyEndPct?: number;
}

export interface InverterSpecs {
  acKw?: number;
  maxPvKw?: number;
  phases?: number;
  mppts?: number;
  maxEfficiencyPct?: number;
  euroEfficiencyPct?: number;
  hybrid?: boolean;
  backup?: string;
  batteryCompatible?: string;
  warrantyYears?: number;
}

export interface BatterySpecs {
  nominalKwh?: number;
  usableKwh?: number;
  maxChargeKw?: number;
  maxDischargeKw?: number;
  roundTripEffPct?: number;
  dodPct?: number;
  chemistry?: string;
  voltage?: string;
  modular?: string;
  cycles?: number;
  warrantyYears?: number;
  compatibleInverters?: string;
}

export interface WindSpecs {
  ratedW?: number;
  ratedWindMs?: number;
  cutInMs?: number;
  rotorDiameterM?: number;
  axis?: string;
  powerCurve?: [number, number][];
}

export interface OtherSpecs {
  kind?: string;
  description?: string;
  unit?: string;
}

export type Specs = ModuleSpecs & InverterSpecs & BatterySpecs & WindSpecs & OtherSpecs;

export interface Offer {
  id: string;
  shop: string;
  url: string;
  price: number | null;
  currency: string | null;
  inStock: boolean | null;
  status: "new" | "ok" | "error" | "blocked";
  error: string | null;
  checkedAt: string | null;
}

export interface CatalogItem {
  id: string;
  category: Category;
  manufacturer: string;
  model: string;
  specs: Specs;
  datasheetUrl: string | null;
  priceRef: number | null;
  priceRefDate: string | null;
  notes: string | null;
  offers: Offer[];
  /** Günstigster aktueller Preis: frisches Shop-Angebot, sonst Richtwert. */
  price: { value: number; source: "shop" | "ref"; date: string | null; shop?: string; url?: string } | null;
}

/** Shop-Preise gelten als aktuell, wenn sie höchstens so alt sind. */
export const OFFER_MAX_AGE_DAYS = 14;

export function bestPrice(item: Pick<CatalogItem, "offers" | "priceRef" | "priceRefDate">, now = Date.now()): CatalogItem["price"] {
  const fresh = item.offers.filter(
    (o) =>
      o.status === "ok" &&
      o.price !== null &&
      o.price > 0 &&
      (o.currency ?? "EUR") === "EUR" &&
      o.inStock !== false &&
      o.checkedAt !== null &&
      now - Date.parse(o.checkedAt) <= OFFER_MAX_AGE_DAYS * 86_400_000,
  );
  if (fresh.length) {
    const o = fresh.reduce((a, b) => (b.price! < a.price! ? b : a));
    return { value: o.price!, source: "shop", date: o.checkedAt, shop: o.shop, url: o.url };
  }
  if (item.priceRef !== null && item.priceRef > 0) return { value: item.priceRef, source: "ref", date: item.priceRefDate };
  return null;
}

/** Preis je Leistungseinheit zum Vergleichen: €/Wp, €/kW oder €/kWh. */
export function unitPrice(item: Pick<CatalogItem, "category" | "specs">, price: number | null | undefined): { value: number; unit: string } | null {
  if (!price) return null;
  const s = item.specs;
  if (item.category === "module" && s.wp) return { value: price / s.wp, unit: "€/Wp" };
  if (item.category === "inverter" && s.acKw) return { value: price / s.acKw, unit: "€/kW" };
  if (item.category === "battery" && (s.usableKwh ?? s.nominalKwh)) return { value: price / (s.usableKwh ?? s.nominalKwh)!, unit: "€/kWh" };
  if (item.category === "wind" && s.ratedW) return { value: (price / s.ratedW) * 1000, unit: "€/kW" };
  return null;
}

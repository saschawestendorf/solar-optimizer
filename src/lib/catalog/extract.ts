/**
 * Liest Preis, Währung und Verfügbarkeit aus einer Produktseite.
 * Reihenfolge: schema.org JSON-LD, dann Microdata, dann Open-Graph-Meta-Tags.
 */
export interface Extracted {
  price: number;
  currency: string | null;
  inStock: boolean | null;
  name: string | null;
  via: "jsonld" | "microdata" | "meta";
}

/** Preisangabe als Zahl. Versteht 1234.56, 1.234,56, 1,234.56 und 1234,56. */
export function parsePrice(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 ? raw : null;
  if (typeof raw !== "string") return null;
  let t = raw.replace(/[^\d.,-]/g, "");
  if (!t) return null;
  const lastComma = t.lastIndexOf(",");
  const lastDot = t.lastIndexOf(".");
  if (lastComma > -1 && lastDot > -1) {
    // Das spätere Zeichen ist das Dezimaltrennzeichen.
    t = lastComma > lastDot ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  } else if (lastComma > -1) {
    // Nur Komma: bei genau drei Nachkommastellen und mehreren Kommas Tausendertrenner, sonst Dezimal.
    const parts = t.split(",");
    t = parts.length > 2 || (parts[1]?.length === 3 && parts[0] !== "0") ? parts.join("") : t.replace(",", ".");
  } else if (lastDot > -1) {
    const parts = t.split(".");
    if (parts.length > 2) t = parts.join("");
  }
  const v = Number(t);
  return Number.isFinite(v) && v > 0 ? v : null;
}

const decode = (s: string) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

function typesOf(node: Record<string, unknown>): string[] {
  const t = node["@type"];
  const list = Array.isArray(t) ? t : [t];
  return list.filter((x): x is string => typeof x === "string").map((x) => x.replace(/^.*[/#]/, "").toLowerCase());
}

function availability(v: unknown): boolean | null {
  if (typeof v !== "string") return null;
  const a = v.toLowerCase();
  if (/instock|limitedavailability|onlineonly|presale|preorder|backorder/.test(a)) return !/outofstock|soldout|discontinued/.test(a);
  if (/outofstock|soldout|discontinued/.test(a)) return false;
  return null;
}

interface OfferHit {
  price: number;
  currency: string | null;
  inStock: boolean | null;
}

function offersOf(value: unknown): OfferHit[] {
  const list = Array.isArray(value) ? value : [value];
  const out: OfferHit[] = [];
  for (const o of list) {
    if (!o || typeof o !== "object") continue;
    const rec = o as Record<string, unknown>;
    const types = typesOf(rec);
    if (types.includes("aggregateoffer")) {
      const nested = rec.offers ? offersOf(rec.offers) : [];
      if (nested.length) out.push(...nested);
      else {
        const p = parsePrice(rec.lowPrice ?? rec.price);
        if (p) out.push({ price: p, currency: str(rec.priceCurrency), inStock: availability(rec.availability) });
      }
      continue;
    }
    let p = parsePrice(rec.price);
    let currency = str(rec.priceCurrency);
    // Manche Shops geben den Preis nur in priceSpecification an.
    if (!p && rec.priceSpecification) {
      const specs = Array.isArray(rec.priceSpecification) ? rec.priceSpecification : [rec.priceSpecification];
      for (const sp of specs) {
        if (sp && typeof sp === "object") {
          const v = parsePrice((sp as Record<string, unknown>).price);
          if (v) {
            p = v;
            currency = currency ?? str((sp as Record<string, unknown>).priceCurrency);
            break;
          }
        }
      }
    }
    if (p) out.push({ price: p, currency, inStock: availability(rec.availability) });
  }
  return out;
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Alle Objekte eines JSON-LD-Baums, auch in @graph und verschachtelt. */
function* walk(node: unknown, depth = 0): Generator<Record<string, unknown>> {
  if (depth > 8 || !node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const n of node) yield* walk(n, depth + 1);
    return;
  }
  const rec = node as Record<string, unknown>;
  yield rec;
  for (const [k, v] of Object.entries(rec)) {
    if (k === "offers") continue;
    if (v && typeof v === "object") yield* walk(v, depth + 1);
  }
}

function fromJsonLd(html: string): Extracted | null {
  const blocks = html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi);
  for (const m of blocks) {
    let data: unknown;
    try {
      data = JSON.parse(m[1].trim().replace(/^<!\[CDATA\[|\]\]>$/g, ""));
    } catch {
      try {
        data = JSON.parse(decode(m[1].trim()));
      } catch {
        continue;
      }
    }
    for (const node of walk(data)) {
      const types = typesOf(node);
      if (!types.some((t) => t === "product" || t === "productgroup" || t === "individualproduct")) continue;
      const hits = offersOf(node.offers).filter((h) => h.price < 1_000_000);
      if (!hits.length) continue;
      // Bei mehreren Angeboten zählt das günstigste lieferbare.
      const available = hits.filter((h) => h.inStock !== false);
      const pick = (available.length ? available : hits).reduce((a, b) => (b.price < a.price ? b : a));
      return { ...pick, name: str(node.name), via: "jsonld" };
    }
  }
  return null;
}

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? decode(m[2] ?? m[3] ?? m[4] ?? "") : null;
}

function fromMicrodata(html: string): Extracted | null {
  const priceTag = html.match(/<[^>]+itemprop\s*=\s*["']?price["']?[^>]*>/i);
  if (!priceTag) return null;
  const p = parsePrice(attr(priceTag[0], "content") ?? html.slice(priceTag.index! + priceTag[0].length).match(/^([^<]{1,40})</)?.[1]);
  if (!p) return null;
  const curTag = html.match(/<[^>]+itemprop\s*=\s*["']?priceCurrency["']?[^>]*>/i);
  const availTag = html.match(/<[^>]+itemprop\s*=\s*["']?availability["']?[^>]*>/i);
  return {
    price: p,
    currency: curTag ? attr(curTag[0], "content") : null,
    inStock: availTag ? availability(attr(availTag[0], "href") ?? attr(availTag[0], "content")) : null,
    name: null,
    via: "microdata",
  };
}

function meta(html: string, property: string): string | null {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const key = attr(m[0], "property") ?? attr(m[0], "name");
    if (key?.toLowerCase() === property) return attr(m[0], "content");
  }
  return null;
}

function fromMeta(html: string): Extracted | null {
  const p = parsePrice(meta(html, "product:price:amount") ?? meta(html, "og:price:amount"));
  if (!p) return null;
  const avail = meta(html, "product:availability") ?? meta(html, "og:availability");
  return {
    price: p,
    currency: meta(html, "product:price:currency") ?? meta(html, "og:price:currency"),
    inStock: avail ? /in ?stock|instock|available/i.test(avail) && !/out/i.test(avail) : null,
    name: meta(html, "og:title"),
    via: "meta",
  };
}

export function extractOffer(html: string): Extracted | null {
  const hit = fromJsonLd(html) ?? fromMicrodata(html) ?? fromMeta(html);
  if (!hit) return null;
  return { ...hit, currency: hit.currency?.toUpperCase() ?? null };
}

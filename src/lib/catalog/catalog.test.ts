import { describe, expect, it } from "vitest";
import { defaultScenario, normalizeScenario } from "../sim/defaults";
import { capexBreakdown, capexOf } from "../sim/engine";
import { applyComponent } from "./apply";
import { extractOffer, parsePrice } from "./extract";
import { isPrivateAddress, parseRobots, robotsAllows } from "./fetch";
import { cleanSpecs, validComponent } from "./store";
import { bestPrice, unitPrice, type CatalogItem } from "./types";

describe("parsePrice", () => {
  it("versteht deutsche und englische Schreibweisen", () => {
    expect(parsePrice("1234.56")).toBe(1234.56);
    expect(parsePrice("1.234,56 €")).toBe(1234.56);
    expect(parsePrice("1,234.56")).toBe(1234.56);
    expect(parsePrice("89,90")).toBe(89.9);
    expect(parsePrice("1.299")).toBe(1.299);
    expect(parsePrice("1.299.000")).toBe(1299000);
    expect(parsePrice(99)).toBe(99);
    expect(parsePrice("0")).toBeNull();
    expect(parsePrice("auf Anfrage")).toBeNull();
  });
});

describe("extractOffer", () => {
  it("liest JSON-LD mit @graph und mehreren Angeboten", () => {
    const html = `<html><head><script type="application/ld+json">
      {"@context":"https://schema.org","@graph":[{"@type":"WebPage","name":"x"},
       {"@type":"Product","name":"Modul 450","offers":[
         {"@type":"Offer","price":"99.00","priceCurrency":"EUR","availability":"https://schema.org/OutOfStock"},
         {"@type":"Offer","price":"104.50","priceCurrency":"EUR","availability":"https://schema.org/InStock"}]}]}
    </script></head></html>`;
    expect(extractOffer(html)).toEqual({ price: 104.5, currency: "EUR", inStock: true, name: "Modul 450", via: "jsonld" });
  });

  it("liest AggregateOffer und priceSpecification", () => {
    const agg = `<script type="application/ld+json">{"@type":["Product"],"offers":{"@type":"AggregateOffer","lowPrice":"1.199,00","priceCurrency":"eur"}}</script>`;
    expect(extractOffer(agg)?.price).toBe(1199);
    expect(extractOffer(agg)?.currency).toBe("EUR");
    const spec = `<script type="application/ld+json">{"@type":"Product","offers":{"@type":"Offer","priceSpecification":{"price":2450,"priceCurrency":"EUR"}}}</script>`;
    expect(extractOffer(spec)?.price).toBe(2450);
  });

  it("überspringt kaputtes JSON und nutzt Microdata", () => {
    const html = `<script type="application/ld+json">{kaputt</script>
      <div itemscope itemtype="https://schema.org/Product"><meta itemprop="price" content="1499.00">
      <meta itemprop="priceCurrency" content="EUR"><link itemprop="availability" href="https://schema.org/InStock"></div>`;
    expect(extractOffer(html)).toMatchObject({ price: 1499, currency: "EUR", inStock: true, via: "microdata" });
  });

  it("nutzt Open-Graph-Meta als letzte Quelle und liefert sonst null", () => {
    const html = `<meta property="product:price:amount" content="89,90"><meta property="product:price:currency" content="EUR">`;
    expect(extractOffer(html)).toMatchObject({ price: 89.9, currency: "EUR", via: "meta" });
    expect(extractOffer("<html><body>Preis: 99 €</body></html>")).toBeNull();
  });
});

describe("robots.txt", () => {
  const txt = `User-agent: *\nDisallow: /checkout\nDisallow: /*?sort=\nAllow: /checkout/info\nCrawl-delay: 5\n\nUser-agent: BadBot\nDisallow: /`;
  it("wendet die Gruppe für alle mit längster Regel an", () => {
    const rules = parseRobots(txt);
    expect(rules.delaySec).toBe(5);
    expect(robotsAllows(rules, "/produkt/modul-450")).toBe(true);
    expect(robotsAllows(rules, "/checkout/warenkorb")).toBe(false);
    expect(robotsAllows(rules, "/checkout/info")).toBe(true);
    expect(robotsAllows(rules, "/liste?sort=preis")).toBe(false);
  });
  it("bevorzugt eine eigene Gruppe für den Preisbot", () => {
    const rules = parseRobots(`User-agent: *\nAllow: /\n\nUser-agent: SolarOptimizerPreisbot\nDisallow: /`);
    expect(robotsAllows(rules, "/produkt")).toBe(false);
  });
});

describe("isPrivateAddress", () => {
  it("sperrt lokale und private Netze", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "::ffff:10.0.0.1"]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    for (const ip of ["8.8.8.8", "172.32.0.1", "2a00:1450::1"]) expect(isPrivateAddress(ip), ip).toBe(false);
  });
});

describe("Katalogeinträge", () => {
  it("prüft Eingaben und filtert unbekannte Datenblattfelder", () => {
    expect(validComponent({ category: "toaster", manufacturer: "x", model: "y" })).toMatch(/Kategorie/);
    const c = validComponent({ category: "module", manufacturer: " Aiko ", model: "Neostar 455", specs: { wp: 455, evil: "x", powerCurve: "nein" }, priceRef: 95 });
    expect(c).toMatchObject({ manufacturer: "Aiko", specs: { wp: 455 }, priceRef: 95 });
    expect(cleanSpecs({ powerCurve: [[5, 300], [3, 50], [4, "x"]] })).toEqual({ powerCurve: [[3, 50], [5, 300]] });
  });
});

const item = (over: Partial<CatalogItem>): CatalogItem => ({
  id: "c1",
  category: "module",
  manufacturer: "Test",
  model: "M",
  specs: {},
  datasheetUrl: null,
  priceRef: null,
  priceRefDate: null,
  notes: null,
  offers: [],
  price: null,
  ...over,
});

describe("Montagekosten", () => {
  it("rechnet Material und Arbeit je Modul getrennt und lässt alte Szenarien unverändert", () => {
    const fresh = normalizeScenario({});
    expect(fresh.costs).toMatchObject({ panel: 87, mountingMaterial: 50, laborRate: 60, laborHoursPerPanel: 0.8, laborHoursInverter: 4, laborHoursBattery: 3 });
    const sizes = { panels: 20, batteryKwh: 10, windCount: 0 };
    const b = capexBreakdown(fresh, sizes);
    expect(b.laborPanels).toBe(20 * 0.8 * 60);
    expect(b.laborHours).toBe(23);
    // Gleiche Summe wie vor der Aufteilung: 185 € je Modul, 600 € und 800 € Grundpreis inklusive Arbeit.
    expect(capexOf(fresh, sizes).total).toBeCloseTo(20 * 185 + 2500 + 600 + fresh.inverter.sizingRatio * 20 * fresh.pv.panelWp / 1000 * 110 + 800 + 10 * 280);

    const old = normalizeScenario({ costs: { panel: 185 } });
    expect(old.costs).toMatchObject({ panel: 185, mountingMaterial: 0, laborHoursPerPanel: 0, laborHoursInverter: 0, laborHoursBattery: 0 });
    const v2 = normalizeScenario({ costs: { panel: 85, mountingMaterial: 50, mountingLabor: 48 }, catalog: { module: "kein-uuid" } });
    expect(v2.costs).toMatchObject({ panel: 85, mountingMaterial: 50, laborHoursPerPanel: 0.8, laborHoursInverter: 0 });
    expect("mountingLabor" in v2.costs).toBe(false);
    expect(v2.catalog.module).toBeNull();
  });
});

describe("Preis und Übernahme", () => {
  it("nimmt das günstigste frische Angebot, sonst den Richtwert", () => {
    const now = Date.parse("2026-12-12T12:00:00Z");
    const offers = [
      { id: "a", shop: "A", url: "https://a", price: 100, currency: "EUR", inStock: true, status: "ok" as const, error: null, checkedAt: "2026-12-11T00:00:00Z" },
      { id: "b", shop: "B", url: "https://b", price: 90, currency: "EUR", inStock: false, status: "ok" as const, error: null, checkedAt: "2026-12-11T00:00:00Z" },
      { id: "c", shop: "C", url: "https://c", price: 80, currency: "EUR", inStock: true, status: "ok" as const, error: null, checkedAt: "2026-10-01T00:00:00Z" },
    ];
    expect(bestPrice({ offers, priceRef: 120, priceRefDate: "2026-12-01" }, now)).toMatchObject({ value: 100, source: "shop", shop: "A" });
    expect(bestPrice({ offers: offers.slice(1), priceRef: 120, priceRefDate: "2026-12-01" }, now)).toMatchObject({ value: 120, source: "ref" });
    expect(unitPrice(item({ specs: { wp: 450 } }), 90)?.value).toBeCloseTo(0.2);
  });

  it("überträgt Modul, Wechselrichter und Speicher ins Szenario", () => {
    const s = defaultScenario();
    const mod = applyComponent(s, item({ specs: { wp: 450, tempCoeffPmaxPctPerK: -0.29, nmotC: 42, annualDegradationPct: 0.35 }, price: { value: 95, source: "shop", date: null } }));
    expect(mod.scenario.pv).toMatchObject({ panelWp: 450, tempCoeff: -0.29, noct: 42, degradation: 0.35 });
    expect(mod.scenario.costs).toMatchObject({ panel: 95, mountingMaterial: 50, laborHoursPerPanel: 0.8 });
    expect(s.pv.panelWp).not.toBe(450); // Original bleibt unverändert

    const inv = applyComponent(s, item({ category: "inverter", specs: { acKw: 8, maxEfficiencyPct: 98.2 }, price: { value: 1890, source: "ref", date: null } }));
    expect(inv.scenario.inverter.mode).toBe("fixed");
    expect(inv.scenario.inverter.fixedKw).toBe(8);
    expect(Math.max(...inv.scenario.inverter.efficiency.map(([, y]) => y))).toBe(98.2);
    expect(inv.scenario.costs).toMatchObject({ inverterFixed: 1890, inverterPerKw: 0 });

    const bat = applyComponent(s, item({ category: "battery", specs: { usableKwh: 10, maxChargeKw: 5, maxDischargeKw: 6, roundTripEffPct: 94 }, price: { value: 4000, source: "shop", date: null } }));
    expect(bat.scenario.battery).toMatchObject({ kwh: 10, minSoc: 0, cRate: 0.5, chargeEff: 97, dischargeEff: 97 });
    expect(bat.scenario.costs).toMatchObject({ batteryFixed: 0, batteryPerKwh: 400 });
    expect(bat.changes.find((c) => c.label === "Speicher je kWh")?.to).toBe("400 €/kWh");
  });
});

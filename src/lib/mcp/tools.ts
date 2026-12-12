import { PLAN_LIMITS, type User } from "../auth";
import { db } from "../db";
import { APPLIANCE_TEMPLATES, defaultScenario, normalizeScenario } from "../sim/defaults";
import { evaluate, prepare, sizesOf } from "../sim/engine";
import { optimize } from "../sim/optimize";
import type { Scenario } from "../sim/types";
import { loadWeather, storedWeather, weatherKey } from "../weather";
import { applyComponent, APPLICABLE } from "../catalog/apply";
import { assertPublicUrl, FetchBlocked } from "../catalog/fetch";
import { addOffer, isAdmin, isCategory, listCatalog, refreshOffers, upsertComponent, validComponent } from "../catalog/store";
import { CATEGORIES, unitPrice, type CatalogItem } from "../catalog/types";
import { deepMerge, ToolError, type ToolDef } from "./protocol";

export interface Ctx {
  user: User;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Obergrenze für die Rastersuche über MCP, damit eine Anfrage in vertretbarer Zeit fertig wird. */
const MAX_COMBINATIONS = 5000;

const r = (v: number, d = 0) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : v);
const pct = (v: number | null) => (v === null || !Number.isFinite(v) ? null : r(v * 100, 1));

async function loadScenario(ctx: Ctx, id: unknown): Promise<{ id: string; scenario: Scenario }> {
  if (typeof id !== "string" || !UUID.test(id)) throw new ToolError("Ungültige Szenario-ID. list_scenarios liefert die IDs.");
  const rows = await db()<{ id: string; data: Scenario }[]>`select id, data from scenarios where id = ${id} and user_id = ${ctx.user.id}`;
  if (!rows[0]) throw new ToolError("Szenario nicht gefunden");
  return { id: rows[0].id, scenario: normalizeScenario(rows[0].data) };
}

function parseScenario(input: unknown): Scenario {
  try {
    const s = normalizeScenario(input);
    if (JSON.stringify(s).length > 300_000) throw new ToolError("Szenario ist zu groß");
    return s;
  } catch (e) {
    if (e instanceof ToolError) throw e;
    throw new ToolError(`Ungültiges Szenario: ${e instanceof Error ? e.message : "unbekannter Fehler"}`);
  }
}

async function weatherFor(s: Scenario) {
  const key = weatherKey(s.site.lat, s.site.lon, s.site.year);
  if (!key) throw new ToolError("Standort oder Wetterjahr im Szenario ist ungültig");
  const w = await storedWeather(key);
  if (!w) {
    throw new ToolError(
      `Für ${key.lat}/${key.lon} (${key.year}) liegen noch keine Wetterdaten vor. Zuerst load_weather mit diesen Werten aufrufen.`,
    );
  }
  return w;
}

function summary(s: Scenario, ev: ReturnType<typeof evaluate>) {
  const { first, econ, sizes } = ev;
  return {
    groessen: { module: sizes.panels, kWp: r(econ.kwp, 2), wechselrichterKw: r(econ.inverterKw, 2), speicherKwh: sizes.batteryKwh, windanlagen: sizes.windCount },
    energieJahr1Kwh: {
      verbrauch: r(first.load),
      pv: r(first.pv),
      wind: r(first.wind),
      direktverbrauch: r(first.direct),
      speicherEntladung: r(first.batteryDischarge),
      netzbezug: r(first.gridImport),
      einspeisung: r(first.gridExport),
    },
    eigenverbrauchsquoteProzent: pct(first.selfConsumption),
    autarkieProzent: pct(first.autarky),
    investitionEuro: Object.fromEntries(Object.entries(econ.capex).map(([k, v]) => [k, r(v)])),
    wirtschaftlichkeit: {
      roiGesamtProzent: pct(econ.roi),
      roiProJahrProzent: pct(econ.roiPerYear),
      kapitalwertEuro: r(econ.npv),
      internerZinsfussProzent: pct(econ.irr),
      amortisationJahre: econ.payback === null ? null : r(econ.payback, 1),
      stromgestehungskostenCtKwh: econ.lcoe === null ? null : r(econ.lcoe, 2),
      stromkostenOhneAnlageJahr1Euro: r(econ.baselineCostYear1),
      stromkostenMitAnlageJahr1Euro: r(econ.costYear1),
      betrachtungJahre: s.life.horizon,
    },
    liquiditaet: econ.rows.map((row) => ({ ...Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === "number" ? r(v) : v])) })),
  };
}

const idSchema = { id: { type: "string", description: "Szenario-ID (UUID) aus list_scenarios" } };
const sizesSchema = {
  panels: { type: "integer", minimum: 0, description: "Zahl der PV-Module" },
  batteryKwh: { type: "number", minimum: 0, description: "Speicherkapazität in kWh" },
  windCount: { type: "integer", minimum: 0, description: "Zahl der Windanlagen" },
};
const rangeSchema = {
  type: "object",
  properties: { min: { type: "number" }, max: { type: "number" }, step: { type: "number" } },
};

export const TOOLS: ToolDef<Ctx>[] = [
  {
    name: "list_scenarios",
    title: "Szenarien auflisten",
    description: "Listet die gespeicherten Szenarien des Kontos mit ID, Name und letzter Änderung sowie Tarif und Speichergrenze.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
    run: async (_a, ctx) => {
      const rows = await db()`select id, name, updated_at from scenarios where user_id = ${ctx.user.id} order by updated_at desc`;
      return { tarif: ctx.user.plan, grenze: PLAN_LIMITS[ctx.user.plan].scenarios, szenarien: rows };
    },
  },
  {
    name: "get_scenario",
    title: "Szenario lesen",
    description:
      "Liefert ein Szenario vollständig als JSON: Standort, Verbraucher, Wärmepumpe (Heizlast und COP je Außentemperatur), E-Auto, PV-Flächen, Wechselrichter, Speicher, Wind, Preise, Kosten, Lebensdauern, Finanzierung und Optimierungsbereiche.",
    inputSchema: { type: "object", properties: idSchema, required: ["id"] },
    annotations: { readOnlyHint: true },
    run: async (a, ctx) => (await loadScenario(ctx, a.id)).scenario,
  },
  {
    name: "get_default_scenario",
    title: "Vorlage-Szenario",
    description: "Liefert das Standardszenario als Vorlage mit allen Feldern und üblichen Werten (Standort Stralsund). Gut als Ausgangspunkt für create_scenario.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
    run: async () => defaultScenario(),
  },
  {
    name: "create_scenario",
    title: "Szenario anlegen",
    description:
      "Legt ein neues Szenario an. changes wird tief in das Standardszenario gemischt (Objekte zusammengeführt, Listen ersetzt), danach geprüft und gespeichert. Die Zahl der Szenarien ist je Tarif begrenzt.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Name des Szenarios" },
        changes: { type: "object", description: "Abweichungen vom Standardszenario, gleiche Struktur wie get_scenario" },
      },
      required: ["name"],
    },
    run: async (a, ctx) => {
      const limit = PLAN_LIMITS[ctx.user.plan].scenarios;
      const [{ count }] = await db()<{ count: number }[]>`select count(*)::int as count from scenarios where user_id = ${ctx.user.id}`;
      if (count >= limit) throw new ToolError(`${ctx.user.plan === "pro" ? "Der Pro-Tarif" : "Der kostenlose Tarif"} erlaubt ${limit} Szenarien. Ein Szenario löschen${ctx.user.plan === "pro" ? "" : " oder auf Pro wechseln"}.`);
      const s = parseScenario({ ...deepMerge(defaultScenario(), a.changes ?? {}), name: String(a.name ?? "").slice(0, 120) || "Neues Szenario" });
      const [row] = await db()<{ id: string }[]>`
        insert into scenarios (user_id, name, data) values (${ctx.user.id}, ${s.name}, ${db().json(s as never)}) returning id`;
      return { id: row.id, name: s.name };
    },
  },
  {
    name: "update_scenario",
    title: "Szenario ändern",
    description:
      "Ändert ein gespeichertes Szenario. changes wird tief in das bestehende Szenario gemischt: Objekte werden zusammengeführt, Listen (z. B. Kurven, Flächen, Verbraucher) vollständig ersetzt. Beispiel: {\"prices\": {\"grid\": 34}, \"battery\": {\"kwh\": 10}}.",
    inputSchema: {
      type: "object",
      properties: { ...idSchema, changes: { type: "object", description: "Zu ändernde Felder, gleiche Struktur wie get_scenario" } },
      required: ["id", "changes"],
    },
    run: async (a, ctx) => {
      const { id, scenario } = await loadScenario(ctx, a.id);
      const s = parseScenario(deepMerge(scenario, a.changes ?? {}));
      await db()`update scenarios set name = ${s.name}, data = ${db().json(s as never)}, updated_at = now() where id = ${id} and user_id = ${ctx.user.id}`;
      return { id, name: s.name, gespeichert: true };
    },
  },
  {
    name: "delete_scenario",
    title: "Szenario löschen",
    description: "Löscht ein gespeichertes Szenario endgültig.",
    inputSchema: { type: "object", properties: idSchema, required: ["id"] },
    annotations: { destructiveHint: true },
    run: async (a, ctx) => {
      const { id } = await loadScenario(ctx, a.id);
      await db()`delete from scenarios where id = ${id} and user_id = ${ctx.user.id}`;
      return { id, geloescht: true };
    },
  },
  {
    name: "load_weather",
    title: "Wetterdaten laden",
    description:
      "Lädt stündliche Einstrahlung, Temperatur, Windgeschwindigkeit und Windrichtung eines Jahres von NASA POWER und speichert sie (einmalig je Standort und Jahr, gerundet auf 0,01°). Dauert beim ersten Mal bis zu einer Minute.",
    inputSchema: {
      type: "object",
      properties: {
        lat: { type: "number", minimum: -90, maximum: 90 },
        lon: { type: "number", minimum: -180, maximum: 180 },
        year: { type: "integer", description: "Abgeschlossenes Kalenderjahr ab 2001" },
      },
      required: ["lat", "lon", "year"],
    },
    run: async (a) => {
      const key = weatherKey(a.lat, a.lon, a.year);
      if (!key) throw new ToolError("Ungültiger Standort oder ungültiges Jahr");
      try {
        const { weather, cached } = await loadWeather(key);
        return { ...key, stunden: weather.ghi.length, ausSpeicher: cached };
      } catch (e) {
        throw new ToolError(`Download von NASA POWER fehlgeschlagen: ${e instanceof Error ? e.message : "unbekannt"}`);
      }
    },
  },
  {
    name: "evaluate_scenario",
    title: "Szenario rechnen",
    description:
      "Rechnet ein Szenario mit den gespeicherten Wetterdaten: Energiebilanz, Eigenverbrauch, Autarkie, Investition, ROI, Kapitalwert, Zinsfuß, Amortisation und Liquidität je Jahr. Optional andere Größen (Module, Speicher, Windanlagen) als im Szenario.",
    inputSchema: { type: "object", properties: { ...idSchema, ...sizesSchema }, required: ["id"] },
    annotations: { readOnlyHint: true },
    run: async (a, ctx) => {
      const { scenario } = await loadScenario(ctx, a.id);
      const weather = await weatherFor(scenario);
      const base = sizesOf(scenario);
      const sizes = {
        panels: a.panels === undefined ? base.panels : Number(a.panels),
        batteryKwh: a.batteryKwh === undefined ? base.batteryKwh : Number(a.batteryKwh),
        windCount: a.windCount === undefined ? base.windCount : Number(a.windCount),
      };
      if (![sizes.panels, sizes.batteryKwh, sizes.windCount].every((v) => Number.isFinite(v) && v >= 0)) throw new ToolError("Ungültige Größen");
      return summary(scenario, evaluate(prepare(scenario, weather), scenario, sizes));
    },
  },
  {
    name: "optimize_scenario",
    title: "Auslegung optimieren",
    description: `Durchsucht Modulzahl, Speichergröße und Zahl der Windanlagen nach dem besten Zielwert: roi (Gesamtüberschuss je Euro), npv (Kapitalwert), irr (Rendite pro Jahr), autarky (höchste Autarkie, bei Gleichstand günstigste Anlage), selfConsumption (höchster Eigenverbrauch, nur mit minAutarky sinnvoll) oder minCapex (geringste Investition, z. B. mit minAutarky 70). constraints begrenzt die Suche: minAutarky und minSelfConsumption in Prozent, maxCapex in Euro, 0 = aus. Ohne Angaben gelten die Bereiche aus dem Szenario. Höchstens ${MAX_COMBINATIONS} Kombinationen je Aufruf. Liefert die zehn besten Varianten.`,
    inputSchema: {
      type: "object",
      properties: {
        ...idSchema,
        objective: { type: "string", enum: ["roi", "npv", "irr", "autarky", "selfConsumption", "minCapex"] },
        constraints: {
          type: "object",
          properties: { minAutarky: { type: "number" }, minSelfConsumption: { type: "number" }, maxCapex: { type: "number" } },
        },
        panels: rangeSchema,
        battery: rangeSchema,
        wind: { type: "object", properties: { min: { type: "integer" }, max: { type: "integer" } } },
        apply: { type: "boolean", description: "Beste Variante als Größen ins Szenario übernehmen und speichern" },
      },
      required: ["id"],
    },
    run: async (a, ctx) => {
      const { id, scenario } = await loadScenario(ctx, a.id);
      const s = parseScenario(
        deepMerge(scenario, {
          optimizer: {
            ...(a.objective ? { objective: a.objective } : {}),
            ...(a.constraints && typeof a.constraints === "object" ? { constraints: a.constraints } : {}),
            ...(a.panels ? { panels: a.panels } : {}),
            ...(a.battery ? { battery: a.battery } : {}),
            ...(a.wind ? { wind: a.wind } : {}),
          },
        }),
      );
      const o = s.optimizer;
      const count = (min: number, max: number, step: number) => Math.floor(Math.abs(max - min) / (step > 0 ? step : 1)) + 1;
      const combos = count(o.panels.min, o.panels.max, o.panels.step) * count(o.battery.min, o.battery.max, o.battery.step) * (Math.abs(Math.round(o.wind.max) - Math.round(o.wind.min)) + 1);
      if (combos > MAX_COMBINATIONS) {
        throw new ToolError(`${combos} Kombinationen sind zu viele (höchstens ${MAX_COMBINATIONS}). Bereiche verkleinern oder Schrittweite erhöhen.`);
      }
      const weather = await weatherFor(s);
      const result = optimize(prepare(s, weather), s);
      if (!result.best) throw new ToolError("Keine Variante erfüllt die Bedingungen. Bereiche erweitern oder constraints lockern.");
      if (a.apply === true) {
        const best = result.best.sizes;
        const applied = parseScenario(deepMerge(scenario, { pv: { panels: best.panels }, battery: { kwh: best.batteryKwh }, wind: { count: best.windCount } }));
        await db()`update scenarios set data = ${db().json(applied as never)}, updated_at = now() where id = ${id} and user_id = ${ctx.user.id}`;
      }
      return {
        ziel: result.objective,
        bedingungen: s.optimizer.constraints,
        erfuellen: result.feasibleCount,
        geprueft: result.evaluated,
        dauerMs: result.durationMs,
        uebernommen: a.apply === true,
        beste: result.top.slice(0, 10).map((c) => ({
          module: c.sizes.panels,
          speicherKwh: c.sizes.batteryKwh,
          windanlagen: c.sizes.windCount,
          roiProzent: pct(c.roi),
          kapitalwertEuro: r(c.npv),
          internerZinsfussProzent: pct(c.irr),
          amortisationJahre: c.payback === null ? null : r(c.payback, 1),
          investitionEuro: r(c.capex),
          autarkieProzent: pct(c.autarky),
          eigenverbrauchProzent: pct(c.selfConsumption),
        })),
      };
    },
  },
  {
    name: "list_appliance_templates",
    title: "Verbrauchervorlagen",
    description: "Listet die Vorlagen für typische Verbraucher mit Tagesprofilen (Watt je Stunde, Werktag und Wochenende) und Jahresverbrauch.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
    run: async () =>
      APPLIANCE_TEMPLATES.map((t) => ({
        name: t.name,
        kwhProJahr: r(((t.weekday.reduce((x, y) => x + y, 0) * 5 + t.weekend.reduce((x, y) => x + y, 0) * 2) / 7) * 365 / 1000),
        werktagW: t.weekday,
        wochenendeW: t.weekend,
      })),
  },
  {
    name: "search_components",
    title: "Komponenten suchen",
    description:
      "Durchsucht den Komponentenkatalog (PV-Module, Wechselrichter, Speicher, Kleinwindanlagen, Zubehör) mit Datenblattwerten und Preisen. " +
      "Preise stammen von Shop-Produktseiten, die der Preisbot täglich liest (quelle 'shop'), sonst aus der Recherche (quelle 'richtwert'). " +
      "Sortierung nach Preis je Leistungseinheit (€/Wp, €/kW, €/kWh) ist voreingestellt.",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string", enum: [...CATEGORIES], description: "module, inverter, battery, wind oder other" },
        query: { type: "string", description: "Freitext in Hersteller und Modell" },
        maxPrice: { type: "number", description: "Höchstpreis je Stück in Euro" },
        sort: { type: "string", enum: ["unitPrice", "price", "name"], description: "Standard unitPrice" },
        limit: { type: "integer", minimum: 1, maximum: 100, description: "Standard 25" },
      },
    },
    annotations: { readOnlyHint: true },
    run: async (a) => {
      let items = await listCatalog(isCategory(a.category) ? { category: a.category } : {});
      const q = typeof a.query === "string" ? a.query.toLowerCase().split(/\s+/).filter(Boolean) : [];
      if (q.length) items = items.filter((i) => q.every((w) => `${i.manufacturer} ${i.model}`.toLowerCase().includes(w)));
      if (typeof a.maxPrice === "number") items = items.filter((i) => i.price && i.price.value <= (a.maxPrice as number));
      const sort = a.sort === "price" || a.sort === "name" ? a.sort : "unitPrice";
      const key = (i: CatalogItem) =>
        sort === "name" ? 0 : sort === "price" ? (i.price?.value ?? Infinity) : (unitPrice(i, i.price?.value)?.value ?? Infinity);
      items.sort((x, y) => key(x) - key(y) || `${x.manufacturer} ${x.model}`.localeCompare(`${y.manufacturer} ${y.model}`));
      const limit = typeof a.limit === "number" ? Math.min(100, Math.max(1, Math.round(a.limit))) : 25;
      return {
        treffer: items.length,
        komponenten: items.slice(0, limit).map(componentSummary),
      };
    },
  },
  {
    name: "get_component",
    title: "Komponente lesen",
    description: "Liefert eine Komponente mit allen Datenblattwerten, Richtwert und allen Shop-Angeboten (Preis, Lieferbarkeit, letzter Abruf, Link).",
    inputSchema: { type: "object", properties: { id: { type: "string", description: "Komponenten-ID aus search_components" } }, required: ["id"] },
    annotations: { readOnlyHint: true },
    run: async (a) => {
      const item = await loadComponent(a.id);
      return { ...componentSummary(item), datenblatt: item.datasheetUrl, richtwert: item.priceRef, richtwertStand: item.priceRefDate, hinweis: item.notes, angebote: item.offers };
    },
  },
  {
    name: "apply_component",
    title: "Komponente ins Szenario übernehmen",
    description:
      "Überträgt Datenblattwerte und Preis einer Komponente in ein gespeichertes Szenario. Modul: Leistung, Temperaturkoeffizient, NOCT, Alterung, Modulpreis (Material steht getrennt in costs.mountingMaterial, Arbeit als Stunden in costs.laborHoursPerPanel/laborHoursInverter/laborHoursBattery mal costs.laborRate; beides bleibt unverändert). Merkt sich die Auswahl in catalog. " +
      "Wechselrichter: feste Nennleistung, Wirkungsgradkurve auf den Datenblatt-Höchstwert skaliert, Preis als Grundpreis. " +
      "Speicher: nutzbare Kapazität, Leistung, Wirkungsgrade, Preis je kWh. Kleinwind: Name, Kennlinie, Preis je Anlage. Liefert die Liste der Änderungen.",
    inputSchema: {
      type: "object",
      properties: {
        scenarioId: { type: "string", description: "Szenario-ID aus list_scenarios" },
        componentId: { type: "string", description: "Komponenten-ID aus search_components" },
        price: { type: "number", minimum: 0, description: "Optional: eigener Preis statt Katalogpreis, z. B. aus einem Angebot" },
      },
      required: ["scenarioId", "componentId"],
    },
    run: async (a, ctx) => {
      const item = await loadComponent(a.componentId);
      if (!APPLICABLE.has(item.category)) throw new ToolError("Zubehör lässt sich nicht direkt übernehmen; Preis bei Bedarf über update_scenario in costs eintragen.");
      const { id, scenario } = await loadScenario(ctx, a.scenarioId);
      const { scenario: next, changes } = applyComponent(scenario, item, {
        price: typeof a.price === "number" && a.price > 0 ? a.price : undefined,
      });
      next.catalog[item.category as "module" | "inverter" | "battery" | "wind"] = item.id;
      const s = parseScenario(next);
      await db()`update scenarios set data = ${db().json(s as never)}, updated_at = now() where id = ${id} and user_id = ${ctx.user.id}`;
      return { id, komponente: `${item.manufacturer} ${item.model}`, aenderungen: changes, gespeichert: true };
    },
  },
  {
    name: "catalog_upsert_component",
    title: "Katalog: Komponente pflegen (Admin)",
    description:
      "Nur Administratoren: legt eine Komponente an oder ändert sie (Schlüssel: category + manufacturer + model). specs enthält Datenblattwerte, " +
      "z. B. Modul {wp, efficiencyPct, tempCoeffPmaxPctPerK, nmotC, annualDegradationPct}, Wechselrichter {acKw, maxPvKw, maxEfficiencyPct, hybrid}, " +
      "Speicher {usableKwh, maxChargeKw, maxDischargeKw, roundTripEffPct}, Wind {ratedW, powerCurve: [[m/s, W], ...]}.",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string", enum: [...CATEGORIES] },
        manufacturer: { type: "string" },
        model: { type: "string" },
        specs: { type: "object" },
        datasheetUrl: { type: "string" },
        priceRef: { type: "number", description: "Richtwert in Euro je Stück" },
        notes: { type: "string" },
      },
      required: ["category", "manufacturer", "model"],
    },
    run: async (a, ctx) => {
      requireAdmin(ctx);
      const c = validComponent(a);
      if (typeof c === "string") throw new ToolError(c);
      return { id: await upsertComponent(c, "admin") };
    },
  },
  {
    name: "catalog_add_offer",
    title: "Katalog: Shop-Angebot hinzufügen (Admin)",
    description:
      "Nur Administratoren: hinterlegt eine Shop-Produktseite für eine Komponente und liest den Preis sofort. Die Seite muss einen maschinenlesbaren Preis haben (schema.org JSON-LD, Microdata oder Open Graph) und die robots.txt muss den Abruf erlauben.",
    inputSchema: {
      type: "object",
      properties: { componentId: { type: "string" }, url: { type: "string" }, shop: { type: "string", description: "Anzeigename des Shops" } },
      required: ["componentId", "url"],
    },
    run: async (a, ctx) => {
      requireAdmin(ctx);
      const item = await loadComponent(a.componentId);
      if (typeof a.url !== "string") throw new ToolError("URL fehlt");
      try {
        await assertPublicUrl(a.url);
      } catch (e) {
        throw new ToolError(e instanceof FetchBlocked ? e.message : "Ungültige URL");
      }
      const res = await addOffer(item.id, a.url, typeof a.shop === "string" ? a.shop : null);
      return { angebotId: res.id, ...res.check };
    },
  },
  {
    name: "catalog_refresh_prices",
    title: "Katalog: Preise neu lesen (Admin)",
    description: "Nur Administratoren: liest die Shop-Preise neu. Mit componentId sofort alle Angebote dieser Komponente, sonst alle, die älter als 20 Stunden sind.",
    inputSchema: { type: "object", properties: { componentId: { type: "string" } } },
    run: async (a, ctx) => {
      requireAdmin(ctx);
      if (a.componentId !== undefined) {
        const item = await loadComponent(a.componentId);
        return refreshOffers({ componentId: item.id, maxAgeHours: 0 });
      }
      return refreshOffers();
    },
  },
];

function requireAdmin(ctx: Ctx) {
  if (!isAdmin(ctx.user.email)) throw new ToolError("Nur für Administratoren (ADMIN_EMAILS).");
}

async function loadComponent(id: unknown): Promise<CatalogItem> {
  if (typeof id !== "string" || !UUID.test(id)) throw new ToolError("Ungültige Komponenten-ID. search_components liefert die IDs.");
  const [item] = await listCatalog({ id });
  if (!item) throw new ToolError("Komponente nicht gefunden");
  return item;
}

function componentSummary(i: CatalogItem) {
  const up = unitPrice(i, i.price?.value);
  return {
    id: i.id,
    kategorie: i.category,
    hersteller: i.manufacturer,
    modell: i.model,
    daten: i.specs,
    preisEuro: i.price?.value ?? null,
    preisQuelle: i.price ? (i.price.source === "shop" ? `shop: ${i.price.shop}` : "richtwert") : null,
    preisStand: i.price?.date ?? null,
    preisJeEinheit: up ? `${r(up.value, up.unit === "€/Wp" ? 3 : 0)} ${up.unit}` : null,
  };
}

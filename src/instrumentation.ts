/**
 * Beim Serverstart: Grundausstattung des Komponentenkatalogs einspielen und den Preisbot starten.
 * Der Preisbot liest alle 6 Stunden die Angebote neu, deren letzter Abruf älter als 20 Stunden ist.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.DATABASE_URL) return;
  const { refreshOffers, seedCatalog } = await import("./lib/catalog/store");
  const seed = (await import("./lib/catalog/seed.json")).default as unknown[];
  try {
    const n = await seedCatalog(seed);
    console.log(`[katalog] ${n} Komponenten aus der Grundausstattung eingespielt`);
  } catch (e) {
    console.error("[katalog] Grundausstattung fehlgeschlagen:", e instanceof Error ? e.message : e);
  }
  if (process.env.CATALOG_REFRESH === "off") return;
  const run = () =>
    refreshOffers()
      .then((r) => r.checked && console.log(`[preisbot] ${r.checked} Angebote geprüft: ${r.ok} ok, ${r.failed} Fehler, ${r.blocked} gesperrt`))
      .catch((e) => console.error("[preisbot] Lauf fehlgeschlagen:", e instanceof Error ? e.message : e));
  setTimeout(run, 90_000).unref();
  setInterval(run, 6 * 3_600_000).unref();
}

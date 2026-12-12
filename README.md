# Solar Optimizer

Web-App zur Auslegung von Photovoltaik, Speicher und Kleinwindkraft für ein Wohnhaus.
Sie rechnet ein ganzes Jahr in Stundenschritten durch und liefert am Ende eine Zahl: den ROI pro Jahr.

## Was die App rechnet

1. **Wetter:** Stundenwerte von [NASA POWER](https://power.larc.nasa.gov/) für Standort und Jahr:
   Globalstrahlung, Diffusstrahlung, Temperatur, Windstärke in 10 m und 50 m, Windrichtung.
   Der Download läuft einmal je Standort und Jahr, danach liegen die Daten in Postgres.
2. **Verbrauch:** Haushalt aus einzelnen Verbrauchern mit Tageskurven für Werktag und Wochenende,
   Wärmepumpe aus Heizlast und Leistungszahl je Außentemperatur, Elektroauto aus einer Ladekurve.
3. **Photovoltaik:** Sonnenstand und Einstrahlung auf jede Dachfläche, Zelltemperatur,
   Schwachlichtkennlinie, Systemverluste, Wechselrichter mit Wirkungsgradkennlinie und Leistungsgrenze.
4. **Wind:** Höhenkorrektur, Standortfaktor, Faktor je Windrichtung, Leistungskennlinie der Anlage.
5. **Speicher:** Füllstand als laufende Summe, begrenzt durch Kapazität, Ladeleistung und Verluste.
   Fehlender Strom kommt aus dem Netz, Überschuss wird eingespeist.
6. **Wirtschaftlichkeit:** Investition je Bauteil, Betriebskosten, Ersatz am Ende der Lebensdauer,
   Restwert, Strompreissteigerung, Einspeisevergütung. Ergebnis: ROI, Kapitalwert, interner Zinsfuß,
   Amortisation, Liquidität je Jahr und Strombilanz.
7. **Optimierung:** Rastersuche über Modulzahl, Speichergröße und Zahl der Windanlagen.
   Ziel ist wahlweise ROI pro Jahr (interner Zinsfuß), Kapitalwert, höchste Autarkie, höchster Eigenverbrauch oder
   geringste Investition. Nebenbedingungen: Mindestautarkie, Mindesteigenverbrauch, Höchstinvestition.
   Bei gleichem Zielwert gewinnt die günstigere Auslegung.

Die Rechnung läuft im Browser, die Optimierung in einem Web Worker. Der Rechenkern liegt in
`src/lib/sim` und hat keine Abhängigkeit zu React oder zur Datenbank.

### Annahmen des Modells

- Der Speicher ist wechselstromseitig angebunden und lädt nur aus Überschuss.
- Die Energieflüsse werden für das erste und das letzte Jahr simuliert und dazwischen linear
  interpoliert. So geht die Alterung der Module ein.
- Der ROI wird annualisiert als interner Zinsfuß ausgewiesen: die jährliche Verzinsung des
  eingesetzten Geldes, vor Finanzierung. Daneben steht der Gesamt-ROI (Überschuss über den
  Betrachtungszeitraum geteilt durch die Investition). Ein Kredit wirkt nur auf die Liquiditätsrechnung.
- Die Winddaten gelten für eine Rasterzelle von rund 50 km in freier Lage. Für einen Standort
  zwischen Häusern müssen Standortfaktor und Richtungsfaktoren angepasst werden, am besten anhand
  eigener Messwerte.
- Die Kennlinien und Preise in den Vorgaben sind Beispielwerte, keine Herstellerdaten oder Angebote.

## Lokal starten

```bash
docker compose up -d          # Postgres auf Port 5544
cp .env.example .env.local
npm install
npm run migrate               # liest DATABASE_URL aus der Umgebung
npm run dev
```

`npm run migrate` braucht `DATABASE_URL` in der Umgebung, zum Beispiel
`DATABASE_URL=postgres://solar:solar@localhost:5544/solar npm run migrate`.

Tests: `npm test`. Typprüfung: `npm run typecheck`.

## Betrieb auf Railway

1. Projekt aus diesem Repository anlegen. Railway baut mit dem `Dockerfile`.
2. Postgres hinzufügen und `DATABASE_URL` im Dienst auf die Datenbank verweisen lassen.
3. Beim Start laufen die Migrationen automatisch (`npm run start`). Die Prüfadresse ist `/api/health`.

## Konten und Tarife

- Ohne Konto bleibt das Szenario im Browser. Export und Import als JSON gehen immer.
- Mit Konto lassen sich Szenarien in der Datenbank speichern.
- Der Tarif steht in `users.plan` (`free` oder `pro`) und begrenzt die Zahl gespeicherter Szenarien
  (`PLAN_LIMITS` in `src/lib/auth.ts`). Gesetzt wird er vom Stripe-Webhook.
- Anmeldung und Registrierung haben noch keine Begrenzung der Versuche.

## Bezahlung über Stripe

Der Wechsel auf Pro läuft über Stripe Checkout, Kündigung und Rechnungen über das Stripe-Kundenportal.
Ist der Preis wiederkehrend, entsteht ein Abo; ist er einmalig, wird Pro dauerhaft freigeschaltet.

Einrichtung:

1. In Stripe ein Produkt „Solar Optimizer Pro“ mit einem Preis anlegen und die Preis-ID (`price_…`) notieren.
2. Webhook-Endpunkt `https://<domain>/api/stripe/webhook` anlegen mit den Ereignissen
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`.
3. Kundenportal in Stripe aktivieren (Einstellungen → Billing → Kundenportal).
4. Variablen setzen: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID`, optional `APP_URL`.

Ohne `STRIPE_SECRET_KEY` und `STRIPE_PRICE_ID` blendet die App den Bezahlweg aus.
Lokal lassen sich Ereignisse mit `stripe listen --forward-to localhost:3000/api/stripe/webhook` testen.

## MCP-Server

Unter `/api/mcp` läuft ein MCP-Server (Streamable HTTP, zustandslos, JSON-Antworten). Anmeldung per
persönlichem Token, das im Konto-Dialog („Konto, Tarif und MCP“) erzeugt wird:

```
claude mcp add --transport http solar-optimizer https://<domain>/api/mcp --header "Authorization: Bearer so_…"
```

Werkzeuge: `list_scenarios`, `get_scenario`, `get_default_scenario`, `create_scenario`, `update_scenario`,
`delete_scenario`, `load_weather`, `evaluate_scenario`, `optimize_scenario` (höchstens 5000 Kombinationen),
`list_appliance_templates`, `search_components`, `get_component`, `apply_component`; für Administratoren zusätzlich
`catalog_upsert_component`, `catalog_add_offer`, `catalog_refresh_prices`. Änderungen werden tief in das Szenario gemischt; Listen werden ersetzt.
Tokens werden nur als SHA-256-Hash gespeichert und lassen sich im Konto widerrufen.

## Komponentenkatalog und Preisbot

Reiter „Komponenten“: Module, Wechselrichter, Speicher, Kleinwindanlagen und Zubehör mit Datenblattwerten,
Preis und Preis je Leistung (€/Wp, €/kW, €/kWh). „Übernehmen“ schreibt Datenblattwerte und Preis ins Szenario
und zeigt vorher jede Änderung.

- Grundausstattung: `src/lib/catalog/seed.json`, wird bei jedem Start eingespielt. Einträge, die ein Admin
  geändert hat, bleiben unberührt; neue Shop-Links kommen dazu.
- Preise: Der Preisbot (`SolarOptimizerPreisbot`, Infoseite `/preisbot`) liest alle 6 Stunden die hinterlegten
  Produktseiten, die älter als 20 Stunden sind. Er nimmt nur maschinenlesbare Preise (schema.org JSON-LD,
  Microdata, Open Graph), beachtet die robots.txt samt Crawl-delay, wartet je Shop mindestens 3 Sekunden
  und ruft keine internen Adressen auf. Marktplätze und Preisvergleicher sind nicht hinterlegt, deren
  Bedingungen verbieten automatisches Auslesen.
- Ein Shop-Preis gilt 14 Tage als aktuell, danach zeigt der Katalog wieder den Richtwert aus der Recherche.
- Pflege: Konten in `ADMIN_EMAILS` sehen im Katalog Felder zum Hinzufügen und Entfernen von Shop-Seiten und
  können Preise sofort neu lesen lassen (auch per MCP).
- Externer Zeitplan (optional): `POST /api/catalog/refresh` mit `Authorization: Bearer $CATALOG_CRON_SECRET`.
  `CATALOG_REFRESH=off` schaltet den eingebauten Zeitplan ab.


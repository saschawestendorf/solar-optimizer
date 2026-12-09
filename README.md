# Solar Optimizer

Web-App zur Auslegung von Photovoltaik, Speicher und Kleinwindkraft für ein Wohnhaus.
Sie rechnet ein ganzes Jahr in Stundenschritten durch und liefert am Ende eine Zahl: den ROI.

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
   Ziel ist wahlweise ROI, Kapitalwert oder interner Zinsfuß.

Die Rechnung läuft im Browser, die Optimierung in einem Web Worker. Der Rechenkern liegt in
`src/lib/sim` und hat keine Abhängigkeit zu React oder zur Datenbank.

### Annahmen des Modells

- Der Speicher ist wechselstromseitig angebunden und lädt nur aus Überschuss.
- Die Energieflüsse werden für das erste und das letzte Jahr simuliert und dazwischen linear
  interpoliert. So geht die Alterung der Module ein.
- Der ROI ist der Überschuss über den Betrachtungszeitraum geteilt durch die Investition, vor
  Finanzierung. Ein Kredit wirkt nur auf die Liquiditätsrechnung.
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
  (`PLAN_LIMITS` in `src/lib/auth.ts`). Eine Bezahlung ist noch nicht angebunden; der Tarif wird
  bisher direkt in der Datenbank gesetzt.
- Anmeldung und Registrierung haben noch keine Begrenzung der Versuche.

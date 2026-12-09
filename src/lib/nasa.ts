import type { Weather } from "./sim/types";

const PARAMETERS = ["ALLSKY_SFC_SW_DWN", "ALLSKY_SFC_SW_DIFF", "T2M", "WS10M", "WD10M", "WS50M"] as const;

type Series = Record<string, number>;

/** Füllt Lücken (Füllwert der NASA) mit dem letzten gültigen Wert. */
function filled(series: Series | undefined, keys: string[], fill: number, fallback: number): number[] {
  let last = fallback;
  return keys.map((k) => {
    const v = series?.[k];
    if (typeof v === "number" && v !== fill && Number.isFinite(v)) last = v;
    return last;
  });
}

/**
 * Lädt ein Jahr stündlicher Wetterdaten von NASA POWER (Zeitbasis UTC).
 * Strahlung in Wh/m², Temperatur in °C, Wind in m/s, Richtung in Grad.
 */
export async function fetchNasaYear(lat: number, lon: number, year: number): Promise<Weather> {
  const url =
    "https://power.larc.nasa.gov/api/temporal/hourly/point" +
    `?parameters=${PARAMETERS.join(",")}&community=RE&longitude=${lon}&latitude=${lat}` +
    `&start=${year}0101&end=${year}1231&format=JSON&time-standard=UTC`;
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000), cache: "no-store" });
  if (!res.ok) throw new Error(`NASA POWER antwortet mit Status ${res.status}`);
  const json = (await res.json()) as {
    properties?: { parameter?: Record<string, Series> };
    header?: { fill_value?: number };
    parameters?: Record<string, { units?: string }>;
  };
  const p = json.properties?.parameter;
  const ghiRaw = p?.ALLSKY_SFC_SW_DWN;
  if (!p || !ghiRaw) throw new Error("NASA POWER hat keine Strahlungsdaten geliefert");
  const fill = json.header?.fill_value ?? -999;
  const keys = Object.keys(ghiRaw).sort();
  if (keys.length < 8760) throw new Error(`Unvollständiges Jahr: nur ${keys.length} Stunden`);

  // Ältere API-Versionen liefern MJ/m² je Stunde statt Wh/m².
  const unit = json.parameters?.ALLSKY_SFC_SW_DWN?.units ?? "Wh/m^2";
  const scale = unit.startsWith("MJ") ? 1000 / 3.6 : 1;
  const valid = (v: number | undefined) => typeof v === "number" && v !== fill && Number.isFinite(v) && v >= 0;

  const ghi = keys.map((k) => (valid(ghiRaw[k]) ? ghiRaw[k] * scale : 0));
  const missing = keys.filter((k) => !valid(ghiRaw[k])).length;
  if (missing > keys.length * 0.1) {
    throw new Error(`Für ${year} fehlen bei der NASA noch ${missing} Stunden Strahlungsdaten. Bitte ein früheres Jahr wählen.`);
  }
  const diff = p.ALLSKY_SFC_SW_DIFF;
  const dhi = keys.map((k) => (valid(diff?.[k]) ? diff![k] * scale : null));

  return {
    lat,
    lon,
    year,
    ghi,
    dhi,
    t2m: filled(p.T2M, keys, fill, 10),
    ws10: filled(p.WS10M, keys, fill, 0),
    wd10: filled(p.WD10M, keys, fill, 0),
    ws50: filled(p.WS50M, keys, fill, 0),
  };
}

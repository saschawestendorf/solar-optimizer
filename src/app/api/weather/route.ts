import { loadWeather, storedWeather, weatherKey } from "@/lib/weather";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

const INVALID = { error: "Ungültiger Standort oder ungültiges Jahr" };

/** Liefert gespeicherte Wetterdaten für Standort und Jahr, falls vorhanden. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const key = weatherKey(q.get("lat"), q.get("lon"), q.get("year"));
  if (!key) return Response.json(INVALID, { status: 400 });
  return Response.json({ weather: await storedWeather(key) });
}

/** Einmaliger Download von NASA POWER; das Ergebnis wird in der Datenbank abgelegt. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { lat?: unknown; lon?: unknown; year?: unknown } | null;
  const key = weatherKey(body?.lat, body?.lon, body?.year);
  if (!key) return Response.json(INVALID, { status: 400 });
  try {
    return Response.json(await loadWeather(key));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Download fehlgeschlagen" }, { status: 502 });
  }
}

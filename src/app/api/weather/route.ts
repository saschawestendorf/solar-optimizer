import { db, hasDb } from "@/lib/db";
import { fetchNasaYear } from "@/lib/nasa";
import type { Weather } from "@/lib/sim/types";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

function parse(lat: unknown, lon: unknown, year: unknown) {
  const la = Math.round(Number(lat) * 100) / 100;
  const lo = Math.round(Number(lon) * 100) / 100;
  const ye = Math.round(Number(year));
  const maxYear = new Date().getFullYear() - 1;
  if (!Number.isFinite(la) || la < -90 || la > 90) return null;
  if (!Number.isFinite(lo) || lo < -180 || lo > 180) return null;
  if (!Number.isFinite(ye) || ye < 2001 || ye > maxYear) return null;
  return { lat: la, lon: lo, year: ye };
}

/** Liefert gespeicherte Wetterdaten für Standort und Jahr, falls vorhanden. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const key = parse(q.get("lat"), q.get("lon"), q.get("year"));
  if (!key) return Response.json({ error: "Ungültiger Standort oder ungültiges Jahr" }, { status: 400 });
  if (!hasDb()) return Response.json({ weather: null });
  const rows = await db()<{ data: Weather }[]>`
    select data from weather where lat = ${key.lat} and lon = ${key.lon} and year = ${key.year}`;
  return Response.json({ weather: rows[0]?.data ?? null });
}

/** Einmaliger Download von NASA POWER; das Ergebnis wird in der Datenbank abgelegt. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { lat?: unknown; lon?: unknown; year?: unknown } | null;
  const key = parse(body?.lat, body?.lon, body?.year);
  if (!key) return Response.json({ error: "Ungültiger Standort oder ungültiges Jahr" }, { status: 400 });

  if (hasDb()) {
    const rows = await db()<{ data: Weather }[]>`
      select data from weather where lat = ${key.lat} and lon = ${key.lon} and year = ${key.year}`;
    if (rows[0]) return Response.json({ weather: rows[0].data, cached: true });
  }
  let weather: Weather;
  try {
    weather = await fetchNasaYear(key.lat, key.lon, key.year);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Download fehlgeschlagen" }, { status: 502 });
  }
  if (hasDb()) {
    await db()`
      insert into weather (lat, lon, year, data) values (${key.lat}, ${key.lon}, ${key.year}, ${db().json(weather as never)})
      on conflict (lat, lon, year) do nothing`;
  }
  return Response.json({ weather, cached: false });
}

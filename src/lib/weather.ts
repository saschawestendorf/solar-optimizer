import { db, hasDb } from "./db";
import { fetchNasaYear } from "./nasa";
import type { Weather } from "./sim/types";

export interface WeatherKey {
  lat: number;
  lon: number;
  year: number;
}

/** Prüft und rundet Standort und Jahr; null bei ungültigen Werten. */
export function weatherKey(lat: unknown, lon: unknown, year: unknown): WeatherKey | null {
  const la = Math.round(Number(lat) * 100) / 100;
  const lo = Math.round(Number(lon) * 100) / 100;
  const ye = Math.round(Number(year));
  const maxYear = new Date().getFullYear() - 1;
  if (lat === null || lat === undefined || !Number.isFinite(la) || la < -90 || la > 90) return null;
  if (lon === null || lon === undefined || !Number.isFinite(lo) || lo < -180 || lo > 180) return null;
  if (!Number.isFinite(ye) || ye < 2001 || ye > maxYear) return null;
  return { lat: la, lon: lo, year: ye };
}

export async function storedWeather(key: WeatherKey): Promise<Weather | null> {
  if (!hasDb()) return null;
  const rows = await db()<{ data: Weather }[]>`
    select data from weather where lat = ${key.lat} and lon = ${key.lon} and year = ${key.year}`;
  return rows[0]?.data ?? null;
}

/** Liefert gespeicherte Daten oder lädt sie einmalig von NASA POWER und speichert sie. */
export async function loadWeather(key: WeatherKey): Promise<{ weather: Weather; cached: boolean }> {
  const stored = await storedWeather(key);
  if (stored) return { weather: stored, cached: true };
  const weather = await fetchNasaYear(key.lat, key.lon, key.year);
  if (hasDb()) {
    await db()`
      insert into weather (lat, lon, year, data) values (${key.lat}, ${key.lon}, ${key.year}, ${db().json(weather as never)})
      on conflict (lat, lon, year) do nothing`;
  }
  return { weather, cached: false };
}

import postgres from "postgres";

let client: ReturnType<typeof postgres> | null = null;

/** Datenbankverbindung, beim ersten Zugriff aufgebaut. */
export function db() {
  if (!client) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL ist nicht gesetzt");
    client = postgres(url, { max: 5, onnotice: () => {} });
  }
  return client;
}

export function hasDb(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

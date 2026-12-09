import { currentUser, PLAN_LIMITS } from "@/lib/auth";
import { db } from "@/lib/db";
import { normalizeScenario } from "@/lib/sim/defaults";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Nicht angemeldet" }, { status: 401 });
  const rows = await db()`
    select id, name, updated_at from scenarios where user_id = ${user.id} order by updated_at desc`;
  return Response.json({ scenarios: rows });
}

export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Nicht angemeldet" }, { status: 401 });
  const text = await req.text();
  if (text.length > 300_000) return Response.json({ error: "Szenario ist zu groß" }, { status: 413 });
  let scenario;
  try {
    scenario = normalizeScenario(JSON.parse(text));
  } catch {
    return Response.json({ error: "Ungültiges Szenario" }, { status: 400 });
  }
  const limit = (PLAN_LIMITS[user.plan] ?? PLAN_LIMITS.free).scenarios;
  const [{ count }] = await db()<{ count: number }[]>`select count(*)::int as count from scenarios where user_id = ${user.id}`;
  if (count >= limit) {
    return Response.json(
      { error: `Im aktuellen Tarif lassen sich ${limit} Szenarien speichern. Ein vorhandenes Szenario überschreiben oder löschen.`, limit },
      { status: 402 },
    );
  }
  const rows = await db()<{ id: string }[]>`
    insert into scenarios (user_id, name, data) values (${user.id}, ${scenario.name}, ${db().json(scenario as never)})
    returning id`;
  return Response.json({ id: rows[0].id });
}

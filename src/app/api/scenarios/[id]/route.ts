import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { normalizeScenario } from "@/lib/sim/defaults";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function guard(ctx: Ctx) {
  const user = await currentUser();
  const { id } = await ctx.params;
  if (!user) return { error: Response.json({ error: "Nicht angemeldet" }, { status: 401 }) };
  if (!UUID.test(id)) return { error: Response.json({ error: "Nicht gefunden" }, { status: 404 }) };
  return { user, id };
}

export async function GET(_req: Request, ctx: Ctx) {
  const g = await guard(ctx);
  if (g.error) return g.error;
  const rows = await db()`select id, name, data from scenarios where id = ${g.id} and user_id = ${g.user.id}`;
  if (!rows[0]) return Response.json({ error: "Nicht gefunden" }, { status: 404 });
  return Response.json({ id: rows[0].id, scenario: rows[0].data });
}

export async function PUT(req: Request, ctx: Ctx) {
  const g = await guard(ctx);
  if (g.error) return g.error;
  const text = await req.text();
  if (text.length > 300_000) return Response.json({ error: "Szenario ist zu groß" }, { status: 413 });
  let scenario;
  try {
    scenario = normalizeScenario(JSON.parse(text));
  } catch {
    return Response.json({ error: "Ungültiges Szenario" }, { status: 400 });
  }
  const rows = await db()`
    update scenarios set name = ${scenario.name}, data = ${db().json(scenario as never)}, updated_at = now()
    where id = ${g.id} and user_id = ${g.user.id} returning id`;
  if (!rows[0]) return Response.json({ error: "Nicht gefunden" }, { status: 404 });
  return Response.json({ id: g.id });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const g = await guard(ctx);
  if (g.error) return g.error;
  await db()`delete from scenarios where id = ${g.id} and user_id = ${g.user.id}`;
  return Response.json({ ok: true });
}

import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { isAdmin } from "@/lib/catalog/store";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user || !isAdmin(user.email)) return Response.json({ error: "Nur für Administratoren" }, { status: 403 });
  const { id } = await ctx.params;
  if (!UUID.test(id)) return Response.json({ error: "Nicht gefunden" }, { status: 404 });
  const rows = await db()`delete from component_offers where id = ${id} returning id`;
  if (!rows.length) return Response.json({ error: "Nicht gefunden" }, { status: 404 });
  return Response.json({ ok: true });
}

import { currentUser } from "@/lib/auth";
import { addOffer, isAdmin, listCatalog } from "@/lib/catalog/store";
import { assertPublicUrl, FetchBlocked } from "@/lib/catalog/fetch";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Shop-Angebot hinzufügen und sofort lesen (nur Admin). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user || !isAdmin(user.email)) return Response.json({ error: "Nur für Administratoren" }, { status: 403 });
  const { id } = await ctx.params;
  if (!UUID.test(id) || !(await listCatalog({ id })).length) return Response.json({ error: "Komponente nicht gefunden" }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { url?: unknown; shop?: unknown } | null;
  if (typeof body?.url !== "string") return Response.json({ error: "URL fehlt" }, { status: 400 });
  try {
    await assertPublicUrl(body.url);
  } catch (e) {
    return Response.json({ error: e instanceof FetchBlocked ? e.message : "Ungültige URL" }, { status: 400 });
  }
  const res = await addOffer(id, body.url, typeof body.shop === "string" ? body.shop : null);
  return Response.json(res);
}

import { currentUser } from "@/lib/auth";
import { hasDb } from "@/lib/db";
import { isAdmin, isCategory, listCatalog, upsertComponent, validComponent } from "@/lib/catalog/store";

export const dynamic = "force-dynamic";

/** Katalog lesen: öffentlich, ohne Anmeldung. */
export async function GET(req: Request) {
  if (!hasDb()) return Response.json({ items: [], admin: false });
  const category = new URL(req.url).searchParams.get("category");
  const items = await listCatalog(isCategory(category) ? { category } : {});
  const user = await currentUser().catch(() => null);
  return Response.json({ items, admin: Boolean(user && isAdmin(user.email)) });
}

/** Komponente anlegen oder ändern (nur Admin). */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user || !isAdmin(user.email)) return Response.json({ error: "Nur für Administratoren" }, { status: 403 });
  const c = validComponent(await req.json().catch(() => null));
  if (typeof c === "string") return Response.json({ error: c }, { status: 400 });
  return Response.json({ id: await upsertComponent(c, "admin") });
}

import { timingSafeEqual } from "node:crypto";
import { currentUser } from "@/lib/auth";
import { isAdmin, refreshOffers } from "@/lib/catalog/store";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cronAuthorized(req: Request): boolean {
  const secret = process.env.CATALOG_CRON_SECRET;
  const header = req.headers.get("authorization");
  if (!secret || !header?.startsWith("Bearer ")) return false;
  const a = Buffer.from(header.slice(7));
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Preise neu lesen. Admin im Browser oder ein externer Zeitplan mit CATALOG_CRON_SECRET.
 * Mit componentId werden alle Angebote dieser Komponente sofort gelesen, sonst nur fällige.
 */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) {
    const user = await currentUser();
    if (!user || !isAdmin(user.email)) return Response.json({ error: "Nur für Administratoren" }, { status: 403 });
  }
  const body = (await req.json().catch(() => ({}))) as { componentId?: unknown };
  const componentId = typeof body.componentId === "string" && UUID.test(body.componentId) ? body.componentId : undefined;
  const report = await refreshOffers(componentId ? { componentId, maxAgeHours: 0 } : {});
  return Response.json(report);
}

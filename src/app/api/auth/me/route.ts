import { currentUser, PLAN_LIMITS } from "@/lib/auth";
import { hasDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!hasDb()) return Response.json({ user: null, accounts: false });
  const user = await currentUser();
  return Response.json({ user, accounts: true, limits: user ? PLAN_LIMITS[user.plan] ?? PLAN_LIMITS.free : null });
}

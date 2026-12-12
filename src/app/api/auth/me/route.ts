import { currentUser, PLAN_LIMITS } from "@/lib/auth";
import { billingEnabled } from "@/lib/billing";
import { db, hasDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!hasDb()) return Response.json({ user: null, accounts: false });
  const user = await currentUser();
  if (!user) return Response.json({ user: null, accounts: true, limits: null, billing: { enabled: billingEnabled() } });
  const [row] = await db()<{ stripe_customer_id: string | null; subscription_status: string | null; lifetime: boolean }[]>`
    select stripe_customer_id, subscription_status, lifetime from users where id = ${user.id}`;
  return Response.json({
    user,
    accounts: true,
    limits: PLAN_LIMITS[user.plan] ?? PLAN_LIMITS.free,
    billing: {
      enabled: billingEnabled(),
      customer: Boolean(row?.stripe_customer_id),
      status: row?.subscription_status ?? null,
      lifetime: row?.lifetime ?? false,
    },
  });
}

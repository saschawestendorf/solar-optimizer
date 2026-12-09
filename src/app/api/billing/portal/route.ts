import { currentUser } from "@/lib/auth";
import { appUrl, billingEnabled, stripe } from "@/lib/billing";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Öffnet das Stripe-Kundenportal (Abo kündigen, Zahlungsart, Rechnungen). */
export async function POST(req: Request) {
  if (!billingEnabled()) return Response.json({ error: "Bezahlung ist nicht eingerichtet" }, { status: 503 });
  const user = await currentUser();
  if (!user) return Response.json({ error: "Nicht angemeldet" }, { status: 401 });
  const [row] = await db()<{ stripe_customer_id: string | null }[]>`select stripe_customer_id from users where id = ${user.id}`;
  if (!row?.stripe_customer_id) return Response.json({ error: "Kein Stripe-Konto vorhanden" }, { status: 404 });
  const session = await stripe().billingPortal.sessions.create({ customer: row.stripe_customer_id, return_url: `${appUrl(req)}/` });
  return Response.json({ url: session.url });
}

import { currentUser } from "@/lib/auth";
import { appUrl, billingEnabled, priceInfo, stripe } from "@/lib/billing";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Startet den Stripe-Checkout für Pro und liefert die Adresse der Bezahlseite. */
export async function POST(req: Request) {
  if (!billingEnabled()) return Response.json({ error: "Bezahlung ist nicht eingerichtet" }, { status: 503 });
  const user = await currentUser();
  if (!user) return Response.json({ error: "Nicht angemeldet" }, { status: 401 });
  if (user.plan === "pro") return Response.json({ error: "Pro ist bereits aktiv" }, { status: 409 });

  const [row] = await db()<{ stripe_customer_id: string | null }[]>`select stripe_customer_id from users where id = ${user.id}`;
  const price = await priceInfo();
  const base = appUrl(req);
  const session = await stripe().checkout.sessions.create({
    mode: price.recurring ? "subscription" : "payment",
    line_items: [{ price: process.env.STRIPE_PRICE_ID!, quantity: 1 }],
    client_reference_id: user.id,
    metadata: { userId: user.id },
    ...(row?.stripe_customer_id ? { customer: row.stripe_customer_id } : { customer_email: user.email }),
    ...(price.recurring
      ? { subscription_data: { metadata: { userId: user.id } } }
      : { customer_creation: "always" as const, invoice_creation: { enabled: true } }),
    allow_promotion_codes: true,
    locale: "de",
    success_url: `${base}/?checkout=success`,
    cancel_url: `${base}/?checkout=cancel`,
  });
  return Response.json({ url: session.url });
}

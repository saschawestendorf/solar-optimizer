import { handleStripeEvent, stripe } from "@/lib/billing";

export const dynamic = "force-dynamic";

/** Empfängt Stripe-Ereignisse. Die Signatur wird mit STRIPE_WEBHOOK_SECRET geprüft. */
export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !process.env.STRIPE_SECRET_KEY) return Response.json({ error: "Webhook ist nicht eingerichtet" }, { status: 503 });
  const signature = req.headers.get("stripe-signature");
  if (!signature) return Response.json({ error: "Signatur fehlt" }, { status: 400 });
  const payload = await req.text();
  let event;
  try {
    event = stripe().webhooks.constructEvent(payload, signature, secret);
  } catch {
    return Response.json({ error: "Ungültige Signatur" }, { status: 400 });
  }
  try {
    const processed = await handleStripeEvent(event);
    return Response.json({ received: true, duplicate: !processed });
  } catch (e) {
    console.error("Stripe-Ereignis fehlgeschlagen", event.type, e);
    return Response.json({ error: "Verarbeitung fehlgeschlagen" }, { status: 500 });
  }
}

import Stripe from "stripe";
import { db } from "./db";

let client: Stripe | null = null;

/** Stripe ist aktiv, wenn Schlüssel und Preis gesetzt sind. */
export function billingEnabled(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_PRICE_ID);
}

export function stripe(): Stripe {
  if (!client) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error("STRIPE_SECRET_KEY ist nicht gesetzt");
    client = new Stripe(key, { appInfo: { name: "solar-optimizer" } });
  }
  return client;
}

export function appUrl(req: Request): string {
  const configured = process.env.APP_URL?.replace(/\/$/, "");
  if (configured) return configured;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const proto = req.headers.get("x-forwarded-proto") ?? "http";
  return host ? `${proto}://${host}` : new URL(req.url).origin;
}

export interface PriceInfo {
  amount: number | null;
  currency: string;
  interval: string | null;
  intervalCount: number;
  recurring: boolean;
}

let priceCache: { at: number; info: PriceInfo } | null = null;

/** Preis aus Stripe, zehn Minuten zwischengespeichert. */
export async function priceInfo(): Promise<PriceInfo> {
  if (priceCache && Date.now() - priceCache.at < 600_000) return priceCache.info;
  const price = await stripe().prices.retrieve(process.env.STRIPE_PRICE_ID!);
  const info: PriceInfo = {
    amount: price.unit_amount,
    currency: price.currency,
    interval: price.recurring?.interval ?? null,
    intervalCount: price.recurring?.interval_count ?? 1,
    recurring: Boolean(price.recurring),
  };
  priceCache = { at: Date.now(), info };
  return info;
}

/** Diese Abo-Zustände schalten Pro frei; past_due behält Pro, solange Stripe noch einzieht. */
const ACTIVE = new Set(["active", "trialing", "past_due"]);

export function planForStatus(status: string | null, lifetime: boolean): "free" | "pro" {
  return lifetime || (status !== null && ACTIVE.has(status)) ? "pro" : "free";
}

async function setSubscription(customerId: string, subscriptionId: string, status: string) {
  await db()`
    update users set
      stripe_subscription_id = ${subscriptionId},
      subscription_status = ${status},
      plan = case when lifetime or ${ACTIVE.has(status)} then 'pro' else 'free' end
    where stripe_customer_id = ${customerId}`;
}

const idOf = (v: string | { id: string } | null | undefined) => (typeof v === "string" ? v : (v?.id ?? null));

/** Verarbeitet ein geprüftes Stripe-Ereignis. Gibt false zurück, wenn es schon verarbeitet wurde. */
export async function handleStripeEvent(event: Stripe.Event): Promise<boolean> {
  const fresh = await db()`
    insert into stripe_events (id, type) values (${event.id}, ${event.type}) on conflict (id) do nothing returning id`;
  if (fresh.length === 0) return false;

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object;
        const userId = session.client_reference_id ?? session.metadata?.userId ?? null;
        const customerId = idOf(session.customer);
        if (!userId || !customerId) break;
        await db()`update users set stripe_customer_id = ${customerId} where id = ${userId}`;
        if (session.mode === "subscription") {
          const subscriptionId = idOf(session.subscription);
          if (subscriptionId) {
            const sub = await stripe().subscriptions.retrieve(subscriptionId);
            await setSubscription(customerId, sub.id, sub.status);
          }
        } else if (session.payment_status === "paid") {
          await db()`update users set lifetime = true, plan = 'pro' where id = ${userId}`;
        }
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const sub = event.data.object;
        const customerId = idOf(sub.customer);
        if (customerId) await setSubscription(customerId, sub.id, event.type === "customer.subscription.deleted" ? "canceled" : sub.status);
        break;
      }
      default:
        break;
    }
  } catch (e) {
    // Ereignis wieder freigeben, damit Stripe es erneut zustellen kann.
    await db()`delete from stripe_events where id = ${event.id}`;
    throw e;
  }
  return true;
}

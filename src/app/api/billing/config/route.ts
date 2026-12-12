import { billingEnabled, priceInfo } from "@/lib/billing";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!billingEnabled()) return Response.json({ enabled: false });
  try {
    return Response.json({ enabled: true, price: await priceInfo() });
  } catch {
    return Response.json({ enabled: false, error: "Preis in Stripe nicht gefunden" });
  }
}

import { handleBody } from "@/lib/mcp/protocol";
import { TOOLS } from "@/lib/mcp/tools";
import { userForToken } from "@/lib/tokens";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

const INFO = {
  name: "solar-optimizer",
  title: "Solar Optimizer",
  version: "1.0.0",
  instructions:
    "Rechnet PV, Speicher und Kleinwind für ein Haus auf Basis stündlicher NASA-POWER-Wetterdaten. Ablauf: list_scenarios oder create_scenario, " +
    "dann load_weather für Standort und Jahr des Szenarios, danach evaluate_scenario oder optimize_scenario. Prozentwerte sind bereits in Prozent angegeben, Energie in kWh, Geld in Euro.",
};

function unauthorized() {
  return Response.json(
    { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Nicht angemeldet: persönliches Token aus dem Konto als Bearer-Token senden." } },
    { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="solar-optimizer"' } },
  );
}

export async function POST(req: Request) {
  const user = await userForToken(req.headers.get("authorization"));
  if (!user) return unauthorized();
  const text = await req.text();
  if (text.length > 400_000) return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Anfrage zu groß" } }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }
  const out = await handleBody(body, TOOLS, { user }, INFO);
  if (out === null) return new Response(null, { status: 202 });
  return Response.json(out);
}

/** Kein Server-Sent-Events-Kanal: der Server ist zustandslos. */
export function GET() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}

export function DELETE() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}

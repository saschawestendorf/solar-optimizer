import { currentUser } from "@/lib/auth";
import { createToken, listTokens } from "@/lib/tokens";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Nicht angemeldet" }, { status: 401 });
  return Response.json({ tokens: await listTokens(user.id) });
}

export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Nicht angemeldet" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { name?: unknown };
  const result = await createToken(user.id, typeof body.name === "string" ? body.name : "");
  if ("error" in result) return Response.json({ error: result.error }, { status: 400 });
  return Response.json(result);
}

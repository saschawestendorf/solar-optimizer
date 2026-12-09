import { createSession, hashPassword, validCredentials } from "@/lib/auth";
import { db } from "@/lib/db";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const cred = validCredentials(body?.email, body?.password);
  if (!cred) return Response.json({ error: "Bitte eine gültige E-Mail-Adresse und ein Passwort mit mindestens 8 Zeichen angeben" }, { status: 400 });
  const hash = await hashPassword(cred.password);
  const rows = await db()<{ id: string }[]>`
    insert into users (email, password_hash) values (${cred.email}, ${hash})
    on conflict (email) do nothing returning id`;
  if (!rows[0]) return Response.json({ error: "Für diese E-Mail-Adresse gibt es bereits ein Konto" }, { status: 409 });
  await createSession(rows[0].id);
  return Response.json({ user: { id: rows[0].id, email: cred.email, plan: "free" } });
}

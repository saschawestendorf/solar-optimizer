import { createSession, validCredentials, verifyPassword } from "@/lib/auth";
import { db } from "@/lib/db";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const cred = validCredentials(body?.email, body?.password);
  const fail = Response.json({ error: "E-Mail-Adresse oder Passwort ist falsch" }, { status: 401 });
  if (!cred) return fail;
  const rows = await db()<{ id: string; email: string; plan: string; password_hash: string }[]>`
    select id, email, plan, password_hash from users where email = ${cred.email}`;
  const user = rows[0];
  if (!user || !(await verifyPassword(cred.password, user.password_hash))) return fail;
  await createSession(user.id);
  return Response.json({ user: { id: user.id, email: user.email, plan: user.plan } });
}

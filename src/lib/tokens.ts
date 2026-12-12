import { createHash, randomBytes } from "node:crypto";
import type { User } from "./auth";
import { db } from "./db";

export const TOKEN_PREFIX = "so_";
const MAX_TOKENS = 20;

const digest = (token: string) => createHash("sha256").update(token).digest("hex");

export interface TokenInfo {
  id: string;
  name: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
}

export async function listTokens(userId: string): Promise<TokenInfo[]> {
  return db()<TokenInfo[]>`
    select id, name, prefix, created_at, last_used_at from api_tokens where user_id = ${userId} order by created_at desc`;
}

/** Legt ein Token an. Der Klartext wird nur hier zurückgegeben und nicht gespeichert. */
export async function createToken(userId: string, name: string): Promise<{ token: string; info: TokenInfo } | { error: string }> {
  const [{ count }] = await db()<{ count: number }[]>`select count(*)::int as count from api_tokens where user_id = ${userId}`;
  if (count >= MAX_TOKENS) return { error: `Höchstens ${MAX_TOKENS} Tokens je Konto` };
  const token = TOKEN_PREFIX + randomBytes(24).toString("hex");
  const label = name.trim().slice(0, 80) || "MCP";
  const [info] = await db()<TokenInfo[]>`
    insert into api_tokens (user_id, name, token_hash, prefix) values (${userId}, ${label}, ${digest(token)}, ${token.slice(0, 9)})
    returning id, name, prefix, created_at, last_used_at`;
  return { token, info };
}

export async function deleteToken(userId: string, id: string): Promise<boolean> {
  const rows = await db()`delete from api_tokens where id = ${id} and user_id = ${userId} returning id`;
  return rows.length > 0;
}

/** Prüft ein Bearer-Token und liefert den Besitzer. */
export async function userForToken(header: string | null): Promise<User | null> {
  const match = header?.match(/^Bearer\s+(\S+)$/i);
  const token = match?.[1];
  if (!token || !token.startsWith(TOKEN_PREFIX) || token.length > 100) return null;
  const rows = await db()<User[]>`
    update api_tokens t set last_used_at = now() from users u
    where t.token_hash = ${digest(token)} and u.id = t.user_id
    returning u.id, u.email, u.plan`;
  return rows[0] ?? null;
}

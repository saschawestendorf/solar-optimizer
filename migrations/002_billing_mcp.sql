alter table users add column if not exists stripe_customer_id text unique;
alter table users add column if not exists stripe_subscription_id text;
alter table users add column if not exists subscription_status text;
-- Einmalzahlung schaltet Pro dauerhaft frei; Abo-Ereignisse stufen dann nicht zurück.
alter table users add column if not exists lifetime boolean not null default false;

-- Bereits verarbeitete Stripe-Ereignisse, damit Wiederholungen nichts doppelt ändern.
create table if not exists stripe_events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now()
);

-- Persönliche Zugangstokens für den MCP-Server. Gespeichert wird nur der Hash.
create table if not exists api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  token_hash text not null unique,
  prefix text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index if not exists api_tokens_user_idx on api_tokens(user_id);

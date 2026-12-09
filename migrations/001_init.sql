create extension if not exists pgcrypto;

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text not null,
  plan text not null default 'free',
  created_at timestamptz not null default now()
);

create table if not exists sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null
);

create table if not exists scenarios (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists scenarios_user_idx on scenarios(user_id);

-- Stündliche Wetterdaten je Standort und Jahr (NASA POWER), einmalig geladen.
create table if not exists weather (
  id uuid primary key default gen_random_uuid(),
  lat numeric(6,2) not null,
  lon numeric(6,2) not null,
  year int not null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  unique (lat, lon, year)
);

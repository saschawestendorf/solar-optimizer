-- Komponentenkatalog: Module, Wechselrichter, Speicher, Kleinwind, Zubehör.
create table if not exists components (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('module', 'inverter', 'battery', 'wind', 'other')),
  manufacturer text not null,
  model text not null,
  specs jsonb not null default '{}',
  datasheet_url text,
  -- Richtwert aus der Recherche, gilt nur, solange kein aktuelles Shop-Angebot vorliegt.
  price_ref numeric(10,2),
  price_ref_date date,
  notes text,
  source text not null default 'seed' check (source in ('seed', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (category, manufacturer, model)
);

-- Produktseiten in Shops, deren Preis der Preisbot regelmäßig liest.
create table if not exists component_offers (
  id uuid primary key default gen_random_uuid(),
  component_id uuid not null references components(id) on delete cascade,
  shop text not null,
  url text not null unique,
  price numeric(10,2),
  currency text,
  in_stock boolean,
  status text not null default 'new' check (status in ('new', 'ok', 'error', 'blocked')),
  error text,
  checked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists component_offers_component_idx on component_offers(component_id);

-- Preisverlauf je Angebot, ein Eintrag je erfolgreichem Abruf mit geändertem Preis.
create table if not exists component_price_history (
  offer_id uuid not null references component_offers(id) on delete cascade,
  price numeric(10,2) not null,
  checked_at timestamptz not null default now()
);
create index if not exists component_price_history_offer_idx on component_price_history(offer_id, checked_at);

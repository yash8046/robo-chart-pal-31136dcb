create table if not exists public.crypto_pairs (
  symbol text primary key,
  label text not null,
  base_asset text not null,
  quote_asset text not null default 'USDT',
  sort_order integer not null default 1000,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

grant select on public.crypto_pairs to anon, authenticated;
grant all on public.crypto_pairs to service_role;

alter table public.crypto_pairs enable row level security;

drop policy if exists "Crypto pairs are publicly readable" on public.crypto_pairs;
create policy "Crypto pairs are publicly readable"
on public.crypto_pairs for select to anon, authenticated using (true);

alter table public.watchlist_stocks
  add column if not exists search_keywords text[] not null default '{}';

insert into public.watchlist_stocks (symbol, name, yahoo_symbol, stock_type, is_active, search_keywords) values
  ('GC=F','Gold (XAU/USD)','GC=F','commodity',true,array['gold','xauusd','xau/usd','gc=f','gcf']),
  ('SI=F','Silver (XAG/USD)','SI=F','commodity',true,array['silver','xagusd','xag/usd','si=f']),
  ('PL=F','Platinum','PL=F','commodity',true,array['platinum','pl=f']),
  ('PA=F','Palladium','PA=F','commodity',true,array['palladium','pa=f'])
on conflict (symbol) do update set
  name = excluded.name,
  yahoo_symbol = excluded.yahoo_symbol,
  stock_type = excluded.stock_type,
  search_keywords = excluded.search_keywords,
  is_active = true;
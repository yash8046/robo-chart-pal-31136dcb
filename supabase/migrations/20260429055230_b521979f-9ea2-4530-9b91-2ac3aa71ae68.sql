alter table public.watchlist_stocks
  add column if not exists pe_ratio numeric,
  add column if not exists market_cap numeric,
  add column if not exists eps numeric,
  add column if not exists revenue numeric,
  add column if not exists dividend_yield numeric,
  add column if not exists fundamentals_status text not null default 'pending',
  add column if not exists fundamentals_checked_at timestamp with time zone,
  add column if not exists fundamentals_source_symbol text;

create index if not exists idx_watchlist_stocks_fundamentals_status
  on public.watchlist_stocks (fundamentals_status, fundamentals_checked_at);

create index if not exists idx_watchlist_stocks_yahoo_symbol
  on public.watchlist_stocks (yahoo_symbol);
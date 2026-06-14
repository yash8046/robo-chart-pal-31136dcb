INSERT INTO public.watchlist_stocks (symbol, name, yahoo_symbol, stock_type, is_active, company_domain)
VALUES ('SPCX', 'Cambria SPAC & New Issue ETF', 'SPCX', 'stock', true, 'cambriafunds.com')
ON CONFLICT (symbol) DO UPDATE
  SET name = EXCLUDED.name,
      yahoo_symbol = EXCLUDED.yahoo_symbol,
      company_domain = EXCLUDED.company_domain,
      is_active = true;
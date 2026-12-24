-- Achievements for US and multi-market trading used the currency of a trade as its
-- market. Rupee accounts trade US stocks in rupees, so their US trades never counted.
-- The stock list decides now, with the same rule as src/lib/tradeMarkets.ts.
--
-- Safe to run twice. Achievements people already have stay.

CREATE OR REPLACE FUNCTION public.stock_trade_market(_symbol text, _currency text)
RETURNS text
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT CASE
    WHEN _symbol ~* '^\^(NSE|BSE|CNX)' THEN 'IN'
    WHEN _symbol LIKE '^%' THEN 'US'
    ELSE COALESCE(
      (SELECT CASE WHEN w.yahoo_symbol ~* '\.(NS|BO)$' THEN 'IN' ELSE 'US' END
         FROM public.watchlist_stocks w WHERE w.symbol = upper(_symbol) LIMIT 1),
      -- Not in the list: only a dollar trade is certain to be a US stock.
      CASE WHEN _currency = 'USD' THEN 'US' END)
  END
$$;
REVOKE ALL ON FUNCTION public.stock_trade_market(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.stock_trade_market(text, text) TO service_role;

DO $patch$
DECLARE
  _def text := pg_get_functiondef('public.claim_achievement_verified(text)'::regprocedure);
  _new text;
BEGIN
  IF _def LIKE '%stock_trade_market%' THEN RETURN; END IF;
  _new := replace(replace(_def,
    $q$market = 'stock' AND currency = 'USD'$q$, $q$market = 'stock' AND public.stock_trade_market(symbol, currency) = 'US'$q$),
    $q$market = 'stock' AND currency = 'INR'$q$, $q$market = 'stock' AND public.stock_trade_market(symbol, currency) = 'IN'$q$);
  IF _new = _def OR _new LIKE '%currency = ''INR''%' OR _new LIKE '%currency = ''USD''%' THEN
    RAISE EXCEPTION 'claim_achievement_verified is not the expected version; update this migration';
  END IF;
  EXECUTE _new;
END
$patch$;

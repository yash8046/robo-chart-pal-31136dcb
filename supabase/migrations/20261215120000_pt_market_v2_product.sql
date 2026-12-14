-- Intraday equity support. Wraps the existing pt_market_buy / pt_market_sell
-- RPCs with an optional per-order _product ('intraday' | 'delivery'). On
-- 'intraday' the wrapper sets app.tools_order_margin so pt_market_buy reads
-- stock_leverage = 5 (block 20 % notional) regardless of the user's plan /
-- custom_margin_settings; delivery falls back to the user's effective
-- margin as before. For sells the short-sell path is already quantity-
-- triggered in pt_market_sell, so the wrapper only passes the leverage
-- setting through for consistency with buy behaviour.
--
-- Why wrappers and not a migration of the inner RPCs: pt_market_buy already
-- reads current_setting('app.tools_order_margin', true) as an override —
-- the wrappers just set that config inside the same transaction before
-- delegating. This keeps the existing RPC signatures and their callers
-- (sip-cron, limit-order fills, bracket execution) untouched.

CREATE OR REPLACE FUNCTION public.pt_market_buy_v2(
  _user_id uuid, _market text, _symbol text, _price numeric, _quantity numeric,
  _charges numeric, _breakdown jsonb, _currency text, _trade_id uuid,
  _position_id uuid, _release_order_amount numeric DEFAULT 0,
  _product text DEFAULT 'delivery'
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _product = 'intraday' THEN
    PERFORM set_config('app.tools_order_margin', '{"stock_leverage": 5}', true);
  END IF;
  RETURN public.pt_market_buy(
    _user_id, _market, _symbol, _price, _quantity, _charges, _breakdown,
    _currency, _trade_id, _position_id, _release_order_amount
  );
END $function$;

CREATE OR REPLACE FUNCTION public.pt_market_sell_v2(
  _user_id uuid, _market text, _symbol text, _position_id uuid, _price numeric,
  _quantity numeric, _charges numeric, _breakdown jsonb, _trade_id uuid,
  _product text DEFAULT 'delivery'
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _product = 'intraday' THEN
    PERFORM set_config('app.tools_order_margin', '{"stock_leverage": 5}', true);
  END IF;
  RETURN public.pt_market_sell(
    _user_id, _market, _symbol, _position_id, _price, _quantity, _charges,
    _breakdown, _trade_id
  );
END $function$;

REVOKE EXECUTE ON FUNCTION public.pt_market_buy_v2 FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.pt_market_sell_v2 FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pt_market_buy_v2 TO service_role;
GRANT EXECUTE ON FUNCTION public.pt_market_sell_v2 TO service_role;

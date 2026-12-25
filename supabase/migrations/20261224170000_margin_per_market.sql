-- Custom margin: separate settings for Indian and US shares. For both backends, safe to run twice.
-- Run it before the new app: older apps keep working with it, the new page needs the columns.
--
-- 1. One leverage and one interest rate were used for Indian and US shares alike. US shares get
--    their own two values. Pledge charges are an Indian fee and no longer apply to US shares.
-- 2. Saving one market wrote all the others too, so changing the leverage for shares also fixed
--    the F&O margin at the 12 % that the page happened to show. Only the values sent are saved now.
-- 3. A limit order without leverage also reserved the pledge charge, which is never taken then.
--
-- Settings that exist today keep their effect: the US values start as a copy of the Indian ones.

ALTER TABLE public.custom_margin_settings ADD COLUMN IF NOT EXISTS us_stock_leverage numeric;
ALTER TABLE public.custom_margin_settings ADD COLUMN IF NOT EXISTS us_stock_interest_pct numeric;
UPDATE public.custom_margin_settings SET us_stock_leverage = stock_leverage WHERE us_stock_leverage IS NULL;
UPDATE public.custom_margin_settings SET us_stock_interest_pct = stock_interest_pct WHERE us_stock_interest_pct IS NULL;
ALTER TABLE public.custom_margin_settings
  ALTER COLUMN us_stock_leverage SET DEFAULT 1, ALTER COLUMN us_stock_leverage SET NOT NULL,
  ALTER COLUMN us_stock_interest_pct SET DEFAULT 0, ALTER COLUMN us_stock_interest_pct SET NOT NULL,
  DROP CONSTRAINT IF EXISTS custom_margin_settings_us_stock_leverage_check,
  DROP CONSTRAINT IF EXISTS custom_margin_settings_us_stock_interest_pct_check,
  ADD CONSTRAINT custom_margin_settings_us_stock_leverage_check CHECK (us_stock_leverage BETWEEN 1 AND 10),
  ADD CONSTRAINT custom_margin_settings_us_stock_interest_pct_check CHECK (us_stock_interest_pct BETWEEN 0 AND 36);

-- A symbol with .NS or .BO is Indian. Otherwise the stock list decides, then the provider symbol.
CREATE OR REPLACE FUNCTION public.tools_stock_is_us(_symbol text, _yahoo_symbol text DEFAULT NULL)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN upper(COALESCE(_symbol, '')) ~ '\.(NS|BO)$' OR upper(COALESCE(_yahoo_symbol, '')) ~ '\.(NS|BO)$' THEN false
    ELSE COALESCE(
      (SELECT upper(w.yahoo_symbol) !~ '\.(NS|BO)$' FROM public.watchlist_stocks w WHERE w.symbol = upper(_symbol) AND w.yahoo_symbol IS NOT NULL),
      NULLIF(_yahoo_symbol, '') IS NOT NULL)
  END;
$function$;

-- The rules for one share, in the shape that orders and positions store.
CREATE OR REPLACE FUNCTION public.tools_stock_margin(_user_id uuid, _symbol text, _yahoo_symbol text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r jsonb := public.tools_effective_margin(_user_id); s public.custom_margin_settings%ROWTYPE;
BEGIN
  IF NOT public.tools_margin_enabled() OR COALESCE(public.current_plan_id(_user_id), 'free') NOT IN ('pro', 'elite') THEN RETURN r; END IF;
  IF public.tools_stock_is_us(_symbol, _yahoo_symbol) THEN
    SELECT * INTO s FROM public.custom_margin_settings WHERE user_id = _user_id;
    r := r || jsonb_build_object('stock_leverage', COALESCE(s.us_stock_leverage, 1), 'stock_interest_pct', COALESCE(s.us_stock_interest_pct, 0), 'pledge_charge', 0, 'unpledge_charge', 0);
  END IF;
  -- Nothing is borrowed without leverage, so nothing is pledged.
  IF (r->>'stock_leverage')::numeric <= 1 THEN r := r || '{"pledge_charge":0,"unpledge_charge":0}'; END IF;
  RETURN r;
END $function$;

CREATE OR REPLACE FUNCTION public.save_custom_margin(_settings jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  u uuid := auth.uid(); old_s public.custom_margin_settings%ROWTYPE; n public.custom_margin_settings%ROWTYPE; found_old boolean;
  s jsonb := COALESCE(_settings, '{}');
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF NOT public.tools_margin_enabled() THEN RAISE EXCEPTION 'Custom margin is disabled'; END IF;
  IF COALESCE(public.current_plan_id(u), 'free') NOT IN ('pro', 'elite') THEN RAISE EXCEPTION 'Pro plan required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(u::text, 1));
  SELECT * INTO old_s FROM public.custom_margin_settings WHERE user_id = u;
  found_old := FOUND;
  -- No settings at all means: back to the defaults. A value that is not sent stays as it is.
  IF _settings IS NOT NULL THEN n := old_s; END IF;
  n.stock_leverage := LEAST(10, GREATEST(1, COALESCE((s->>'stock_leverage')::numeric, n.stock_leverage, 1)));
  n.stock_interest_pct := LEAST(36, GREATEST(0, COALESCE((s->>'stock_interest_pct')::numeric, n.stock_interest_pct, 0)));
  n.pledge_charge := LEAST(1000, GREATEST(0, COALESCE((s->>'pledge_charge')::numeric, n.pledge_charge, 0)));
  n.unpledge_charge := LEAST(1000, GREATEST(0, COALESCE((s->>'unpledge_charge')::numeric, n.unpledge_charge, 0)));
  n.us_stock_leverage := LEAST(10, GREATEST(1, COALESCE((s->>'us_stock_leverage')::numeric, n.us_stock_leverage, 1)));
  n.us_stock_interest_pct := LEAST(36, GREATEST(0, COALESCE((s->>'us_stock_interest_pct')::numeric, n.us_stock_interest_pct, 0)));
  n.crypto_leverage := LEAST(10, GREATEST(1, COALESCE((s->>'crypto_leverage')::numeric, n.crypto_leverage, 1)));
  IF s ? 'fno_margin_pct' THEN -- null: use the margin of the app
    n.fno_margin_pct := CASE WHEN s->>'fno_margin_pct' IS NULL THEN NULL ELSE LEAST(1, GREATEST(0.05, (s->>'fno_margin_pct')::numeric)) END;
  END IF;
  INSERT INTO public.custom_margin_settings (user_id, stock_leverage, stock_interest_pct, pledge_charge, unpledge_charge, us_stock_leverage, us_stock_interest_pct, crypto_leverage, fno_margin_pct)
  VALUES (u, n.stock_leverage, n.stock_interest_pct, n.pledge_charge, n.unpledge_charge, n.us_stock_leverage, n.us_stock_interest_pct, n.crypto_leverage, n.fno_margin_pct)
  ON CONFLICT (user_id) DO UPDATE SET stock_leverage = EXCLUDED.stock_leverage, stock_interest_pct = EXCLUDED.stock_interest_pct,
    pledge_charge = EXCLUDED.pledge_charge, unpledge_charge = EXCLUDED.unpledge_charge, us_stock_leverage = EXCLUDED.us_stock_leverage,
    us_stock_interest_pct = EXCLUDED.us_stock_interest_pct, crypto_leverage = EXCLUDED.crypto_leverage, fno_margin_pct = EXCLUDED.fno_margin_pct, updated_at = now()
  RETURNING * INTO n;
  INSERT INTO public.custom_margin_audit (user_id, actor_id, old_settings, new_settings) VALUES (u, u, CASE WHEN found_old THEN to_jsonb(old_s) END, to_jsonb(n));
  RETURN to_jsonb(n);
END $function$;

CREATE OR REPLACE FUNCTION public.tools_snapshot_order_margin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_TABLE_NAME = 'limit_orders' THEN
    NEW.margin_settings := public.tools_stock_margin(NEW.user_id, NEW.symbol, NEW.yahoo_symbol);
  ELSE
    NEW.margin_settings := public.tools_effective_margin(NEW.user_id);
  END IF;
  RETURN NEW;
END $function$;

REVOKE ALL ON FUNCTION public.tools_stock_is_us(text, text), public.tools_stock_margin(uuid, text, text), public.tools_snapshot_order_margin() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tools_stock_is_us(text, text), public.tools_stock_margin(uuid, text, text), public.tools_snapshot_order_margin() TO service_role;
REVOKE ALL ON FUNCTION public.save_custom_margin(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_custom_margin(jsonb) TO authenticated, service_role;

-- The order functions ask for the rules of the share. The rest of each function stays as it is.
CREATE OR REPLACE FUNCTION pg_temp.swap(_sig text, _from text, _to text, _times integer) RETURNS void LANGUAGE plpgsql AS $swap$
DECLARE
  _def text := pg_get_functiondef(to_regprocedure(_sig));
BEGIN
  IF _def IS NULL THEN RAISE EXCEPTION '% does not exist. Nothing was changed.', _sig; END IF;
  IF position(_to IN _def) > 0 THEN RETURN; END IF; -- applied before
  IF (length(_def) - length(replace(_def, _from, ''))) / length(_from) <> _times THEN
    RAISE EXCEPTION '% differs from the version this migration changes. Nothing was changed.', _sig;
  END IF;
  EXECUTE replace(_def, _from, _to);
END $swap$;

DO $orders$
BEGIN
  PERFORM pg_temp.swap('public.pt_market_buy(uuid,text,text,numeric,numeric,numeric,jsonb,text,uuid,uuid,numeric)',
    'public.tools_effective_margin(_user_id)', $b$CASE WHEN _market = 'stock' THEN public.tools_stock_margin(_user_id, _symbol, _breakdown->>'yahoo_symbol') ELSE public.tools_effective_margin(_user_id) END$b$, 1);
  PERFORM pg_temp.swap('public.place_limit_buy_order(uuid,text,text,text,numeric,numeric,text,boolean,timestamptz,timestamptz)',
    'public.tools_effective_margin(_user_id)', 'public.tools_stock_margin(_user_id, _symbol, _yahoo_symbol)', 2);
  PERFORM pg_temp.swap('public.place_bracket_order(uuid,text,text,text,numeric,numeric,numeric,numeric,text)',
    'public.tools_effective_margin(_user_id)', 'public.tools_stock_margin(_user_id, _symbol, _yahoo_symbol)', 2);
END $orders$;

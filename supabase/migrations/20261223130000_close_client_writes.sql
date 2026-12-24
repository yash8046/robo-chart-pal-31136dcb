-- Closes ways to change credits, practice cash and AI results from outside the app.
-- Anyone with an account can call the public API directly, so whatever a user may
-- write there has to be harmless. Run after 20261223120000_trading_repairs.sql.
--
-- Safe to run twice. No rows are changed or removed.

-- 1. Stored AI analyses belong to the user who paid for them.
--    Before: any signed-in user could complete, fail or overwrite another user's job,
--    the content came from their app, and other users then paid 2 credits to open it.
--    The app also stored its own fallback as a finished analysis when no AI had answered.
--    Now each user gets their own row, and a job only counts as finished after the server
--    charged that user for an AI answer. A second user runs the normal analysis at the
--    same price; the "ai-analysis" function still reuses its own cached answers.

CREATE OR REPLACE FUNCTION public.ai_analysis_start_job(_asset_key text, _asset_type text, _symbol text, _display_symbol text DEFAULT NULL::text, _timeframe text DEFAULT NULL::text, _force boolean DEFAULT false)
RETURNS public.ai_analysis_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _row public.ai_analysis_jobs;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;

  PERFORM public.ai_analysis_reap_stale(_uid, _asset_key);

  IF NOT _force THEN
    SELECT * INTO _row FROM public.ai_analysis_jobs
     WHERE user_id = _uid AND asset_key = _asset_key AND status = 'completed'
       AND result IS NOT NULL AND expires_at > now()
     ORDER BY completed_at DESC LIMIT 1;
    IF FOUND THEN RETURN _row; END IF;
  END IF;

  INSERT INTO public.ai_analysis_jobs (user_id, asset_key, asset_type, symbol, display_symbol, timeframe, status, started_at)
  VALUES (_uid, _asset_key, _asset_type, _symbol, _display_symbol, _timeframe, 'processing', now())
  ON CONFLICT (user_id, asset_key) WHERE status = ANY (ARRAY['queued'::text, 'processing'::text]) DO NOTHING
  RETURNING * INTO _row;
  IF FOUND THEN RETURN _row; END IF;

  -- The same user already runs this analysis, for example on another device.
  SELECT * INTO _row FROM public.ai_analysis_jobs
   WHERE user_id = _uid AND asset_key = _asset_key AND status IN ('queued','processing')
   ORDER BY created_at DESC LIMIT 1;
  RETURN _row;
END;
$function$;

CREATE OR REPLACE FUNCTION public.ai_analysis_complete_job(_job_id uuid, _result jsonb, _expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone, _expiration_reason text DEFAULT NULL::text, _market_state text DEFAULT NULL::text, _market_session text DEFAULT NULL::text, _volatility_snapshot jsonb DEFAULT NULL::jsonb, _data_timestamp timestamp with time zone DEFAULT NULL::timestamp with time zone, _notify boolean DEFAULT true)
RETURNS public.ai_analysis_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _row public.ai_analysis_jobs;
  _exp timestamptz := LEAST(COALESCE(_expires_at, now() + interval '2 hours'), now() + interval '36 hours');
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  IF _exp <= now() THEN _exp := now() + interval '20 minutes'; END IF;

  SELECT * INTO _row FROM public.ai_analysis_jobs WHERE id = _job_id AND user_id = _uid FOR UPDATE;
  IF NOT FOUND OR _row.status = 'completed' THEN RETURN _row; END IF;

  -- No charge since the start means that no AI answered.
  IF _result IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.credit_ledger l
     WHERE l.user_id = _uid AND l.kind = 'consume' AND l.source = 'ai:ai-analysis'
       AND l.created_at >= COALESCE(_row.started_at, _row.created_at)
  ) THEN
    RETURN public.ai_analysis_release_job(_job_id, 'No AI answer');
  END IF;

  UPDATE public.ai_analysis_jobs
     SET status = 'completed', result = _result, progress = 100,
         generated_at = now(), completed_at = now(),
         expires_at = _exp,
         expiration_reason = COALESCE(_expiration_reason, 'Standard validity window.'),
         market_state = _market_state, market_session = _market_session,
         volatility_snapshot = _volatility_snapshot,
         data_timestamp = COALESCE(_data_timestamp, now()), error = NULL
   WHERE id = _job_id
   RETURNING * INTO _row;

  IF _notify AND _row.notified_at IS NULL THEN
    INSERT INTO public.notifications (user_id, category, title, body, data)
    VALUES (
      _row.user_id, 'ai_analysis', 'AI Analysis Ready',
      'Your AI analysis for ' || COALESCE(_row.display_symbol, _row.symbol) || ' is now available.',
      jsonb_build_object(
        'url', CASE WHEN _row.asset_type = 'crypto'
                    THEN '/crypto/' || _row.symbol || '?tab=ai'
                    ELSE '/stock/' || _row.symbol || '?tab=ai' END,
        'job_id', _row.id, 'symbol', _row.symbol, 'asset_type', _row.asset_type,
        'dedupe_key', 'ai_job:' || _row.id
      )
    );
    UPDATE public.ai_analysis_jobs SET notified_at = now() WHERE id = _row.id RETURNING * INTO _row;
  END IF;

  RETURN _row;
END;
$function$;

CREATE OR REPLACE FUNCTION public.ai_analysis_fail_job(_job_id uuid, _error text)
RETURNS public.ai_analysis_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _row public.ai_analysis_jobs;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  UPDATE public.ai_analysis_jobs
     SET status = 'failed', failed_at = now(), error = left(COALESCE(_error,'Unknown error'), 500)
   WHERE id = _job_id AND user_id = _uid AND status IN ('queued','processing')
   RETURNING * INTO _row;
  RETURN _row;
END;
$function$;

CREATE OR REPLACE FUNCTION public.ai_analysis_release_job(_job_id uuid, _reason text DEFAULT NULL::text)
RETURNS public.ai_analysis_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _row public.ai_analysis_jobs;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  UPDATE public.ai_analysis_jobs
     SET status = 'expired', completed_at = now(),
         error = COALESCE(_reason, 'Released without a stored result')
   WHERE id = _job_id AND user_id = _uid AND status IN ('queued','processing')
   RETURNING * INTO _row;
  RETURN _row;
END;
$function$;

REVOKE ALL ON FUNCTION
  public.ai_analysis_start_job(text, text, text, text, text, boolean),
  public.ai_analysis_complete_job(uuid, jsonb, timestamptz, text, text, text, jsonb, timestamptz, boolean),
  public.ai_analysis_fail_job(uuid, text),
  public.ai_analysis_release_job(uuid, text),
  public.ai_analysis_latest(text)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.ai_analysis_start_job(text, text, text, text, text, boolean),
  public.ai_analysis_complete_job(uuid, jsonb, timestamptz, text, text, text, jsonb, timestamptz, boolean),
  public.ai_analysis_fail_job(uuid, text),
  public.ai_analysis_release_job(uuid, text),
  public.ai_analysis_latest(text)
TO authenticated, service_role;

-- 2. Practice cash and SIP holdings change only on the server. Users could set any
--    balance or holding themselves; the app stopped doing this when "paper-trade" came.
DROP POLICY IF EXISTS "Users insert own balance" ON public.portfolio_balance;
DROP POLICY IF EXISTS "Users update own balance" ON public.portfolio_balance;
DROP POLICY IF EXISTS "Users insert own sip_holdings" ON public.sip_holdings;
DROP POLICY IF EXISTS "Users update own sip_holdings" ON public.sip_holdings;
DROP POLICY IF EXISTS "Users insert own sip sell orders" ON public.sip_sell_orders;
DROP POLICY IF EXISTS "Users cancel own queued sip sell orders" ON public.sip_sell_orders;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.portfolio_balance, public.sip_holdings, public.sip_sell_orders FROM anon, authenticated;

-- 3. AI credits. A row in the old "user_credits" table is added to the real balance as
--    purchased credits, so users must not create one.
DROP POLICY IF EXISTS "Users insert own credits" ON public.user_credits;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.user_credits FROM anon, authenticated;

-- 4. Subscriptions. The app may create the free row and count daily use, nothing else.
--    The Razorpay ids, the test flag and the platform were open to edits.
DROP POLICY IF EXISTS "Users can insert own subscription" ON public.user_subscriptions;
CREATE POLICY "Users can insert own subscription" ON public.user_subscriptions
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND plan = 'starter' AND COALESCE(monthly_credits, 0) = 0
    AND COALESCE(purchased_credits, 0) = 0 AND razorpay_subscription_id IS NULL AND razorpay_customer_id IS NULL);
REVOKE UPDATE, DELETE, TRUNCATE ON public.user_subscriptions FROM anon, authenticated;
GRANT UPDATE (daily_credits_used, monthly_credits_used, daily_insight_count, daily_backtest_count, daily_us_insight_count, updated_at)
  ON public.user_subscriptions TO authenticated;

-- 5. SIP sales. Both functions took the price from the caller, so users could sell at
--    any price. "paper-trade" and "execute-limit-orders" set it on the server.
REVOKE ALL ON FUNCTION
  public.sell_sip_units(uuid, uuid, numeric, numeric),
  public.execute_sip_sell_order(uuid, uuid, numeric, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.sell_sip_units(uuid, uuid, numeric, numeric),
  public.execute_sip_sell_order(uuid, uuid, numeric, text)
TO service_role;

-- 6. SIP sales queued while the market is closed never filled: the function wrote
--    columns that "sip_transactions" does not have, so every attempt was rolled back.
CREATE OR REPLACE FUNCTION public.execute_sip_sell_order(_user_id uuid, _order_id uuid, _current_price numeric, _reason text DEFAULT 'limit_triggered'::text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _order public.limit_orders%ROWTYPE;
  _holding public.sip_holdings%ROWTYPE;
  _plan_id uuid;
  _sell_qty numeric;
  _proceeds numeric;
  _cost_basis numeric;
  _remaining_qty numeric;
  _remaining_invested numeric;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RETURN jsonb_build_object('error','forbidden');
  END IF;
  IF _current_price IS NULL OR _current_price <= 0 THEN
    RETURN jsonb_build_object('error','invalid_price');
  END IF;

  SELECT * INTO _order FROM public.limit_orders
   WHERE id = _order_id AND user_id = _user_id AND order_kind = 'sip_sell'
     AND status IN ('pending','open','triggered','executing')
   FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('result','already_final_or_not_found'); END IF;

  SELECT * INTO _holding FROM public.sip_holdings
   WHERE id = _order.sip_holding_id AND user_id = _user_id
   FOR UPDATE;
  IF NOT FOUND OR _holding.total_qty <= 0 THEN
    UPDATE public.limit_orders
       SET status = 'failed', updated_at = now(), last_status_reason = 'holding_missing'
     WHERE id = _order.id;
    RETURN jsonb_build_object('error','holding_missing');
  END IF;

  _sell_qty := LEAST(_order.quantity, _holding.total_qty);
  _proceeds := round(_sell_qty * _current_price, 4);
  _cost_basis := COALESCE(_order.cost_basis_inr * _sell_qty / NULLIF(_order.quantity, 0), _holding.avg_price * _sell_qty);
  _remaining_qty := _holding.total_qty - _sell_qty;
  _remaining_invested := GREATEST(0, _holding.total_invested - _cost_basis);

  -- One cash pool for all markets.
  INSERT INTO public.portfolio_balance (user_id, market, balance, initial_balance, currency, locked_balance)
  VALUES (_user_id, 'stock', 10000000 + _proceeds, 10000000, 'INR', 0)
  ON CONFLICT (user_id, market)
  DO UPDATE SET balance = public.portfolio_balance.balance + _proceeds, updated_at = now();

  IF _remaining_qty <= 0.00000001 THEN
    DELETE FROM public.sip_holdings WHERE id = _holding.id;
  ELSE
    UPDATE public.sip_holdings
       SET total_qty = _remaining_qty, total_invested = _remaining_invested,
           avg_price = _remaining_invested / _remaining_qty, updated_at = now()
     WHERE id = _holding.id;
  END IF;

  -- History needs a plan; a holding can outlive a deleted one.
  SELECT id INTO _plan_id FROM public.sip_plans
   WHERE user_id = _user_id AND symbol = _holding.symbol AND asset_type = _holding.asset_type
   ORDER BY created_at DESC LIMIT 1;
  IF _plan_id IS NOT NULL THEN
    INSERT INTO public.sip_transactions (sip_id, user_id, symbol, price, quantity, total, action, reason, metadata)
    VALUES (_plan_id, _user_id, _holding.symbol, _current_price, _sell_qty, _proceeds, 'sell', 'Queued SIP units sold',
      jsonb_build_object('order_id', _order.id, 'cost_basis', _cost_basis, 'realized_pnl', _proceeds - _cost_basis));
  END IF;

  UPDATE public.limit_orders
     SET status = 'filled', executed_price = _current_price, avg_fill_price = _current_price,
         filled_quantity = _sell_qty, remaining_quantity = 0,
         executed_at = now(), updated_at = now(), last_status_reason = _reason
   WHERE id = _order.id;

  RETURN jsonb_build_object('result','success','proceeds',_proceeds,'pnl',_proceeds - _cost_basis,'sell_qty',_sell_qty);
END;
$function$;

-- Practice trading repairs. Safe to run twice. Run it before deploying the
-- matching execute-limit-orders, notify-milestones and
-- refresh-paper-position-prices functions.

-- 1. The order job runs as service_role, which has no auth.uid(). The old check
--    refused it, so orders only ended while the user had the app open.
CREATE OR REPLACE FUNCTION public.expire_limit_order(_user_id uuid, _order_id uuid, _reason text DEFAULT 'expired_eod'::text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _order public.limit_orders%ROWTYPE;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' AND auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  SELECT * INTO _order
  FROM public.limit_orders
  WHERE id = _order_id AND user_id = _user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'order_not_found');
  END IF;

  IF _order.status NOT IN ('pending', 'open', 'triggered', 'partially_filled') THEN
    RETURN jsonb_build_object('result', 'already_final', 'status', _order.status);
  END IF;

  IF _order.side = 'buy' AND _order.locked_amount > 0 THEN
    UPDATE public.portfolio_balance
    SET locked_balance = GREATEST(locked_balance - _order.locked_amount, 0),
        updated_at = now()
    WHERE user_id = _user_id AND market = 'stock';
  END IF;

  UPDATE public.limit_orders
  SET status = 'cancelled',
      cancelled_at = now(),
      updated_at = now(),
      remaining_quantity = 0,
      last_status_reason = _reason
  WHERE id = _order.id;

  RETURN jsonb_build_object('result', 'success', 'reason', _reason, 'unlocked', _order.locked_amount);
END;
$function$;

REVOKE ALL ON FUNCTION public.expire_limit_order(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.expire_limit_order(uuid, uuid, text) TO authenticated, service_role;

-- 2. Tata Motors trades as TMPV since its demerger. The app already showed the
--    TMPV price; the server still asked for the retired symbol, so holdings could
--    not be sold and orders could not fill.
UPDATE public.watchlist_stocks SET yahoo_symbol = 'TMPV.NS'
WHERE symbol = 'TATAMOTORS' AND yahoo_symbol = 'TATAMOTORS.NS';

-- 3. Trades store their profit in "pnl"; "realized_pnl" was never filled, so profit
--    milestones and profit achievements stayed at zero. All amounts are account
--    rupees ("currency" only says how the account shows them), so nothing goes into
--    the *_usd columns that the job multiplies by the exchange rate.
CREATE OR REPLACE FUNCTION public.milestone_profit_candidates(p_since timestamptz, p_until timestamptz, p_after uuid, p_limit integer)
RETURNS TABLE(user_id uuid, realized_native numeric, realized_usd numeric, existing_keys text[])
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  WITH u AS (
    SELECT DISTINCT t.user_id FROM public.paper_trades t
    WHERE t.user_id IS NOT NULL
      AND (p_since IS NULL OR t.created_at > p_since)
      AND t.created_at <= p_until
      AND (p_after IS NULL OR t.user_id > p_after)
    ORDER BY t.user_id
    LIMIT least(greatest(coalesce(p_limit, 500), 1), 1000)
  )
  SELECT u.user_id,
    (SELECT coalesce(sum(coalesce(t.realized_pnl, t.pnl)), 0) FROM public.paper_trades t WHERE t.user_id = u.user_id),
    0::numeric,
    coalesce((SELECT array_agg(m.milestone_key) FROM public.user_milestones m WHERE m.user_id = u.user_id), '{}'::text[])
  FROM u ORDER BY u.user_id;
$function$;

CREATE OR REPLACE FUNCTION public.milestone_portfolio_candidates(p_after uuid, p_limit integer)
RETURNS TABLE(user_id uuid, bal_native numeric, bal_usd numeric, pos_native numeric, pos_usd numeric, existing_keys text[])
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  WITH u AS (
    SELECT x.user_id FROM (
      SELECT b.user_id FROM public.portfolio_balance b
      UNION
      SELECT pp.user_id FROM public.paper_positions pp
    ) x
    WHERE x.user_id IS NOT NULL AND (p_after IS NULL OR x.user_id > p_after)
    ORDER BY x.user_id
    LIMIT least(greatest(coalesce(p_limit, 500), 1), 1000)
  )
  SELECT u.user_id,
    (SELECT coalesce(sum(b.balance), 0) FROM public.portfolio_balance b WHERE b.user_id = u.user_id),
    0::numeric,
    (SELECT coalesce(sum(coalesce(pp.current_price, pp.entry_price, 0) * coalesce(pp.quantity, 0)), 0) FROM public.paper_positions pp WHERE pp.user_id = u.user_id),
    0::numeric,
    coalesce((SELECT array_agg(m.milestone_key) FROM public.user_milestones m WHERE m.user_id = u.user_id), '{}'::text[])
  FROM u ORDER BY u.user_id;
$function$;

REVOKE ALL ON FUNCTION public.milestone_profit_candidates(timestamptz, timestamptz, uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.milestone_portfolio_candidates(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.milestone_profit_candidates(timestamptz, timestamptz, uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.milestone_portfolio_candidates(uuid, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.recalc_achievement_profit(_user_id uuid, _extra_realized numeric DEFAULT 0, _extra_unrealized numeric DEFAULT 0)
RETURNS TABLE(out_highest numeric, out_current numeric, out_last_recalc timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_realized numeric := 0;
  v_unrealized numeric := 0;
  v_current numeric := 0;
  v_extra numeric := 0;
BEGIN
  IF v_caller IS NOT NULL AND v_caller IS DISTINCT FROM _user_id
     AND NOT (public.has_role(v_caller, 'admin') OR public.has_role(v_caller, 'super_admin')) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF v_caller IS NULL THEN
    v_extra := COALESCE(_extra_realized, 0) + COALESCE(_extra_unrealized, 0);
  END IF;

  SELECT COALESCE(SUM(COALESCE(pt.realized_pnl, pt.pnl)), 0) INTO v_realized
    FROM public.paper_trades pt
    WHERE pt.user_id = _user_id;

  SELECT COALESCE(SUM(
    CASE
      WHEN LOWER(COALESCE(pp.side,'long')) IN ('short','sell') THEN (pp.entry_price - pp.current_price) * pp.quantity
      ELSE (pp.current_price - pp.entry_price) * pp.quantity
    END
  ), 0) INTO v_unrealized
    FROM public.paper_positions pp
    WHERE pp.user_id = _user_id AND pp.current_price IS NOT NULL AND pp.entry_price IS NOT NULL;

  v_current := v_realized + v_unrealized + v_extra;

  UPDATE public.profiles AS pr
    SET current_achievement_profit = v_current,
        highest_achievement_profit = GREATEST(COALESCE(pr.highest_achievement_profit, 0), v_current),
        achievement_profit_last_recalc = now()
    WHERE pr.id = _user_id;

  RETURN QUERY
    SELECT pr.highest_achievement_profit, pr.current_achievement_profit, pr.achievement_profit_last_recalc
    FROM public.profiles pr WHERE pr.id = _user_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.recalc_achievement_profit(uuid, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recalc_achievement_profit(uuid, numeric, numeric) TO authenticated, service_role;

-- 4. GTT orders. The check on "expires_at" also ran on status changes, so an order
--    past its end could neither expire nor be cancelled and kept using up the
--    user's limit. An order can also not outlive its contract.
CREATE OR REPLACE FUNCTION public.gtt_validate()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    NEW.expires_at := LEAST(NEW.expires_at, (NEW.expiry + time '15:30') AT TIME ZONE 'Asia/Kolkata');
    IF NEW.expires_at <= now() THEN RAISE EXCEPTION 'gtt_expiry_past'; END IF;
    IF NEW.expires_at > now() + interval '1 year' THEN RAISE EXCEPTION 'gtt_expiry_too_far'; END IF;
  END IF;
  IF NEW.order_type = 'limit' AND NEW.limit_price IS NULL THEN RAISE EXCEPTION 'gtt_limit_price_required'; END IF;
  IF NEW.kind = 'option' AND (NEW.option_type IS NULL OR NEW.strike IS NULL) THEN RAISE EXCEPTION 'gtt_option_leg_incomplete'; END IF;
  RETURN NEW;
END;
$function$;

-- 5. Both minute jobs started at 09:30 although the market opens at 09:15 (03:45 UTC).
--    Orders past their end keep the GTT job alive until it has expired them.
CREATE OR REPLACE FUNCTION public.gtt_sync_eval_schedule()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE needed boolean; jid bigint; endpoint text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('gtt_eval_schedule'));
  SELECT EXISTS(SELECT 1 FROM public.gtt_orders WHERE status = 'active') INTO needed;
  SELECT jobid INTO jid FROM cron.job WHERE jobname = 'gtt-eval';
  -- Each project calls its own functions. The address used to be fixed in this function,
  -- so a copied database asked the original project to check its GTTs.
  SELECT regexp_replace(callback_url, '/fno-check-orders/?$', '/gtt-eval') INTO endpoint
    FROM public.fno_order_worker_config WHERE callback_url ~ '/fno-check-orders/?$' LIMIT 1;
  IF needed AND jid IS NULL AND endpoint IS NOT NULL THEN
    PERFORM cron.schedule('gtt-eval', '* 3-10 * * 1-5', format($job$
      SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.get_cron_secret()),
        body := '{}'::jsonb,
        timeout_milliseconds := 50000
      ) WHERE (now() AT TIME ZONE 'Asia/Kolkata')::time BETWEEN time '09:15' AND time '15:30';
    $job$, endpoint));
  ELSIF NOT needed AND jid IS NOT NULL THEN
    PERFORM cron.unschedule(jid);
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fno_sync_order_schedule()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE needed boolean; jid bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('fno_order_schedule'));
  SELECT EXISTS(SELECT 1 FROM public.fno_orders WHERE status IN ('pending','open'))
      OR EXISTS(SELECT 1 FROM public.fno_order_events WHERE status IN ('pending','sending') AND attempts < 3) INTO needed;
  SELECT jobid INTO jid FROM cron.job WHERE jobname = 'fno-check-orders';
  IF needed AND jid IS NULL AND EXISTS(SELECT 1 FROM public.fno_order_worker_config WHERE callback_url IS NOT NULL) THEN
    PERFORM cron.schedule('fno-check-orders', '* 3-10 * * 1-5', 'SELECT public.fno_dispatch_order_tick();');
  ELSIF NOT needed AND jid IS NOT NULL THEN
    PERFORM cron.unschedule(jid);
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.gtt_sync_eval_schedule(), public.fno_sync_order_schedule() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gtt_sync_eval_schedule(), public.fno_sync_order_schedule() TO service_role;

-- Jobs that already run keep their old hours otherwise.
DO $do$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job
    WHERE jobname IN ('gtt-eval', 'fno-check-orders') AND schedule = '* 4-10 * * 1-5';
  PERFORM public.gtt_sync_eval_schedule();
  PERFORM public.fno_sync_order_schedule();
END;
$do$;

-- 6. Limit orders are placed straight in the database, so the pause for practice
--    trading ("paper_trading_kill" in the admin panel) has to be checked here too.
--    Orders the server creates itself, such as the exit legs of a bracket, continue.
CREATE OR REPLACE FUNCTION public.limit_orders_check_pause()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND EXISTS (SELECT 1 FROM public.feature_flags WHERE key = 'paper_trading_kill' AND enabled) THEN
    RAISE EXCEPTION 'Paper trading is paused right now.';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.limit_orders_check_pause() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS limit_orders_check_pause ON public.limit_orders;
CREATE TRIGGER limit_orders_check_pause BEFORE INSERT ON public.limit_orders
  FOR EACH ROW EXECUTE FUNCTION public.limit_orders_check_pause();

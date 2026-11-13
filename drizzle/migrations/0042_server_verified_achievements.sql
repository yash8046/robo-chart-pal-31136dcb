-- 1) Positions, trades and achievement evidence are server-written only.
DROP POLICY IF EXISTS "Users insert own positions" ON public.paper_positions;
DROP POLICY IF EXISTS "Users update own positions" ON public.paper_positions;
DROP POLICY IF EXISTS "Users delete own positions" ON public.paper_positions;
REVOKE INSERT, UPDATE, DELETE ON public.paper_positions FROM anon, authenticated;

DROP POLICY IF EXISTS "Users insert own trades" ON public.paper_trades;
REVOKE INSERT, UPDATE, DELETE ON public.paper_trades FROM anon, authenticated;

DROP POLICY IF EXISTS "Users insert own sip_transactions" ON public.sip_transactions;
REVOKE INSERT, UPDATE, DELETE ON public.sip_transactions FROM anon, authenticated;

DROP POLICY IF EXISTS "Users insert own streak" ON public.user_streaks;
REVOKE INSERT, UPDATE, DELETE ON public.user_streaks FROM anon, authenticated;

DROP POLICY IF EXISTS "Users insert own level" ON public.user_levels;
CREATE POLICY "Users insert own starting level" ON public.user_levels
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND xp = 0 AND level = 1);

-- 2) Achievement rows can only be created through the verifying RPC.
DROP POLICY IF EXISTS "Users insert own achievements" ON public.user_achievements;
REVOKE INSERT, UPDATE, DELETE ON public.user_achievements FROM anon, authenticated;

-- 3) Achievement-profit watermark columns cannot be written directly by app users.
CREATE OR REPLACE FUNCTION public.protect_achievement_profit_columns()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.highest_achievement_profit := 0;
      NEW.current_achievement_profit := 0;
      NEW.achievement_profit_last_recalc := NULL;
    ELSE
      NEW.highest_achievement_profit := OLD.highest_achievement_profit;
      NEW.current_achievement_profit := OLD.current_achievement_profit;
      NEW.achievement_profit_last_recalc := OLD.achievement_profit_last_recalc;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_protect_achievement_profit_columns ON public.profiles;
CREATE TRIGGER trg_protect_achievement_profit_columns
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_achievement_profit_columns();

-- 4) Recalculation: own account (or admin) only; caller-supplied extras ignored
--    unless invoked by a trusted server context with no end-user session.
CREATE OR REPLACE FUNCTION public.recalc_achievement_profit(_user_id uuid, _extra_realized numeric DEFAULT 0, _extra_unrealized numeric DEFAULT 0)
 RETURNS TABLE(out_highest numeric, out_current numeric, out_last_recalc timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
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

  SELECT COALESCE(SUM(pt.realized_pnl), 0) INTO v_realized
    FROM public.paper_trades pt
    WHERE pt.user_id = _user_id AND pt.realized_pnl IS NOT NULL;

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

-- 5) Verified achievement claims.
CREATE OR REPLACE FUNCTION public.claim_achievement(_achievement_id text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_id text := btrim(COALESCE(_achievement_id, ''));
  v_ok boolean := false;
  v_trades bigint := 0;
  v_n integer;
  v_profit numeric := 0;
  v_cur integer := 0; v_max integer := 0; v_losses integer := 0; v_comeback boolean := false;
  v_markets integer := 0;
  r record;
  v_inserted integer;
  c_catalog constant text[] := ARRAY[
    'first_trade','trades_10','trades_50','trades_100','trades_250','trades_500','trades_1000','profit_10k','profit_1l','profit_10l','win_streak_3','win_streak_5','win_streak_10','long_trade_10','short_trade_10','long_trade_50','short_trade_50','profit_50k','profit_5l','profit_1cr','win_streak_15','comeback_kid','limit_order_first','limit_order_10','us_first_trade','multi_market','crypto_trader','crypto_10','us_trade_10','crypto_50','us_trade_50','three_markets','fundamentals_5','fundamentals_25','fundamentals_info_5','fundamentals_info_all','crypto_views_10','mover_tap_5','region_switch','search_pro','learn_rsi','learn_ema','learn_5','learn_10','learn_all','concept_repeat','pattern_view_first','pattern_view_10','strategy_info_3','strategy_info_all','explain_chart_5','explain_chart_25','used_backtest','backtest_5','backtest_20','ai_5','ai_10','ai_25','watchlist_5','watchlist_15','streak_7','streak_14','streak_30','used_drawing','drawings_10','used_indicator','indicators_5','created_sip','sip_3','used_strategy','fno_first_trade','fno_first_strategy','fno_profit_squareoff','fno_payoff_analyzed','used_export','used_price_alert','alerts_5','used_fullscreen','explain_chart','viewed_50_stocks','mission_complete_10','backtest_50','backtest_100','ai_50','ai_100','watchlist_30','streak_60','streak_100','drawings_50','indicators_10','sip_executed_first','sip_executed_10','strategy_3','export_5','alerts_15','alert_triggered','mission_complete_25','mission_complete_50','profile_visit','avatar_changed','notifications_opened','magnet_used','crosshair_used','timeframe_explorer','fullscreen_5','level_5','level_10','level_25','level_50','level_100','viewed_100_stocks','algobot_first_chat','algobot_10_chats','algobot_50_chats'
  ];
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  PERFORM public.assert_not_banned(v_uid);

  IF NOT (v_id = ANY (c_catalog)) THEN RETURN 'invalid'; END IF;
  IF EXISTS (SELECT 1 FROM public.user_achievements WHERE user_id = v_uid AND achievement_id = v_id) THEN
    RETURN 'already';
  END IF;

  IF v_id = 'first_trade' OR v_id LIKE 'trades\_%' THEN
    SELECT (SELECT count(*) FROM public.paper_trades WHERE user_id = v_uid)
         + (SELECT count(*) FROM public.sip_transactions WHERE user_id = v_uid AND status = 'success')
      INTO v_trades;
    v_ok := v_trades >= CASE v_id WHEN 'first_trade' THEN 1 ELSE substring(v_id from 8)::int END;

  ELSIF v_id LIKE 'profit\_%' THEN
    SELECT COALESCE(highest_achievement_profit, 0) INTO v_profit FROM public.profiles WHERE id = v_uid;
    v_ok := COALESCE(v_profit, 0) >= CASE v_id
      WHEN 'profit_10k' THEN 10000 WHEN 'profit_50k' THEN 50000 WHEN 'profit_1l' THEN 100000
      WHEN 'profit_5l' THEN 500000 WHEN 'profit_10l' THEN 1000000 WHEN 'profit_1cr' THEN 10000000 END;

  ELSIF v_id LIKE 'win\_streak\_%' OR v_id = 'comeback_kid' THEN
    FOR r IN SELECT pnl FROM public.paper_trades WHERE user_id = v_uid AND pnl IS NOT NULL ORDER BY created_at, id LOOP
      IF r.pnl > 0 THEN
        v_cur := v_cur + 1; v_max := GREATEST(v_max, v_cur);
        IF v_losses >= 2 THEN v_comeback := true; END IF;
        v_losses := 0;
      ELSE
        v_cur := 0; v_losses := v_losses + 1;
      END IF;
    END LOOP;
    IF v_id = 'comeback_kid' THEN v_ok := v_comeback;
    ELSE v_ok := v_max >= substring(v_id from 12)::int; END IF;

  ELSIF v_id LIKE 'long\_trade\_%' OR v_id LIKE 'short\_trade\_%' THEN
    SELECT count(*) INTO v_trades FROM public.paper_trades
      WHERE user_id = v_uid
        AND lower(side) = ANY (CASE WHEN v_id LIKE 'long%' THEN ARRAY['buy','long'] ELSE ARRAY['sell','short'] END);
    v_ok := v_trades >= regexp_replace(v_id, '^.*_', '')::int;

  ELSIF v_id IN ('limit_order_first','limit_order_10') THEN
    SELECT (SELECT count(*) FROM public.limit_orders WHERE user_id = v_uid AND COALESCE(order_kind,'limit') = 'limit')
         + (SELECT count(*) FROM public.crypto_limit_orders WHERE user_id = v_uid)
      INTO v_trades;
    v_ok := v_trades >= CASE v_id WHEN 'limit_order_first' THEN 1 ELSE 10 END;

  ELSIF v_id IN ('crypto_trader','crypto_10','crypto_50') THEN
    SELECT count(*) INTO v_trades FROM public.paper_trades WHERE user_id = v_uid AND market = 'crypto';
    v_ok := v_trades >= CASE v_id WHEN 'crypto_trader' THEN 1 WHEN 'crypto_10' THEN 10 ELSE 50 END;

  ELSIF v_id IN ('us_first_trade','us_trade_10','us_trade_50') THEN
    SELECT count(*) INTO v_trades FROM public.paper_trades WHERE user_id = v_uid AND market = 'stock' AND currency = 'USD';
    v_ok := v_trades >= CASE v_id WHEN 'us_first_trade' THEN 1 WHEN 'us_trade_10' THEN 10 ELSE 50 END;

  ELSIF v_id IN ('multi_market','three_markets') THEN
    SELECT (EXISTS (SELECT 1 FROM public.paper_trades WHERE user_id = v_uid AND market = 'stock' AND currency = 'INR'))::int
         + (EXISTS (SELECT 1 FROM public.paper_trades WHERE user_id = v_uid AND market = 'stock' AND currency = 'USD'))::int
         + (EXISTS (SELECT 1 FROM public.paper_trades WHERE user_id = v_uid AND market = 'crypto'))::int
      INTO v_markets;
    v_ok := v_markets >= CASE v_id WHEN 'multi_market' THEN 2 ELSE 3 END;

  ELSIF v_id LIKE 'watchlist\_%' THEN
    SELECT count(*) INTO v_trades FROM public.user_watchlist WHERE user_id = v_uid;
    v_ok := v_trades >= substring(v_id from 11)::int;

  ELSIF v_id LIKE 'streak\_%' THEN
    SELECT GREATEST(COALESCE(max(longest_streak), 0), COALESCE(max(current_streak), 0)) INTO v_n
      FROM public.user_streaks WHERE user_id = v_uid;
    v_ok := COALESCE(v_n, 0) >= substring(v_id from 8)::int;

  ELSIF v_id LIKE 'level\_%' THEN
    SELECT COALESCE(max(level), 1) INTO v_n FROM public.user_levels WHERE user_id = v_uid;
    v_ok := COALESCE(v_n, 1) >= substring(v_id from 7)::int;

  ELSIF v_id IN ('created_sip','sip_3') THEN
    SELECT count(*) INTO v_trades FROM public.sip_plans WHERE user_id = v_uid;
    v_ok := v_trades >= CASE v_id WHEN 'created_sip' THEN 1 ELSE 3 END;

  ELSIF v_id IN ('sip_executed_first','sip_executed_10') THEN
    SELECT count(*) INTO v_trades FROM public.sip_transactions WHERE user_id = v_uid AND status = 'success';
    v_ok := v_trades >= CASE v_id WHEN 'sip_executed_first' THEN 1 ELSE 10 END;

  ELSIF v_id IN ('fno_first_trade','fno_first_strategy') THEN
    v_ok := EXISTS (SELECT 1 FROM public.paper_fno_trades WHERE user_id = v_uid)
         OR EXISTS (SELECT 1 FROM public.fno_orders WHERE user_id = v_uid AND executed_at IS NOT NULL)
         OR EXISTS (
              SELECT 1 FROM public.fno_paper_accounts a
              WHERE a.user_id = v_uid
                AND ((jsonb_typeof(a.state->'positions') = 'array' AND jsonb_array_length(a.state->'positions') > 0)
                  OR (jsonb_typeof(a.state->'history') = 'array' AND jsonb_array_length(a.state->'history') > 0)));

  ELSIF v_id = 'fno_profit_squareoff' THEN
    v_ok := EXISTS (SELECT 1 FROM public.paper_fno_trades WHERE user_id = v_uid AND realized > 0)
         OR EXISTS (
              SELECT 1 FROM public.fno_paper_accounts a,
                LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(a.state->'history') = 'array' THEN a.state->'history' ELSE '[]'::jsonb END) h
              WHERE a.user_id = v_uid AND COALESCE(NULLIF(h->>'realized','')::numeric, 0) > 0);

  ELSE
    -- On-device learning/feature-usage milestones: valid catalogue IDs only.
    v_ok := true;
  END IF;

  IF NOT v_ok THEN RETURN 'not_eligible'; END IF;

  INSERT INTO public.user_achievements (user_id, achievement_id, unlocked_at)
    VALUES (v_uid, v_id, now())
    ON CONFLICT (user_id, achievement_id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN CASE WHEN v_inserted > 0 THEN 'unlocked' ELSE 'already' END;
END;
$function$;
REVOKE ALL ON FUNCTION public.claim_achievement(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_achievement(text) TO authenticated, service_role;
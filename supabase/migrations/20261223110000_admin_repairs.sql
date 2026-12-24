-- Admin panel repairs. Run after 20261223100000_payment_state_repairs.sql and
-- before deploying the matching app build and admin-* edge functions.
-- Nothing here changes user balances, plans, purchases or trades when it runs.
-- Long functions are patched in place from their deployed definition; every
-- patch fails loudly if its anchor text is missing, and is safe to run twice.

CREATE OR REPLACE FUNCTION pg_temp.patch_function(_fn regprocedure, _from text, _to text)
RETURNS void LANGUAGE plpgsql AS $patch$
DECLARE _def text := pg_get_functiondef(_fn);
BEGIN
  IF position(_to IN _def) > 0 THEN RETURN; END IF;
  IF position(_from IN _def) = 0 THEN RAISE EXCEPTION 'patch anchor not found in %', _fn; END IF;
  EXECUTE replace(_def, _from, _to);
END $patch$;

-- 1. Role alignment ----------------------------------------------------------
-- role_permissions already says who may read each section; these functions
-- hard-coded "admin only", so the other roles saw a page that always failed.
SELECT pg_temp.patch_function('public.admin_ai_usage_summary(integer)'::regprocedure,
  $a$IF NOT is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;$a$, $b$PERFORM public.assert_permission('panel.read.ai_usage');$b$);
SELECT pg_temp.patch_function('public.admin_recent_ai_usage(integer,text)'::regprocedure,
  $a$IF NOT is_admin(auth.uid()) THEN RAISE EXCEPTION 'Forbidden'; END IF;$a$,
  $b$PERFORM public.assert_permission('panel.read.ai_usage');$b$);
SELECT pg_temp.patch_function('public.admin_statistics_overview()'::regprocedure,
  $a$IF v_uid IS NULL OR NOT public.is_admin(v_uid) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;$a$, $b$PERFORM public.assert_permission('panel.read.revenue');$b$);
SELECT pg_temp.patch_function('public.admin_plan_breakdown()'::regprocedure,
  $a$assert_permission('panel.read.users')$a$, $b$assert_permission('panel.read.dashboard')$b$);
SELECT pg_temp.patch_function('public.admin_user_detail(uuid)'::regprocedure,
  $a$IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;$a$,
  $b$PERFORM public.assert_permission('panel.read.users');$b$);
SELECT pg_temp.patch_function('public.admin_resolve_abuse_report(uuid,text,text)'::regprocedure,
  $a$IF NOT is_admin(auth.uid()) THEN RAISE EXCEPTION 'Forbidden'; END IF;$a$,
  $b$PERFORM public.assert_permission('abuse.resolve');$b$);

-- This policy asked for a permission that does not exist, so the list of margin
-- changes was empty for everyone.
ALTER POLICY admin_margin_audit ON public.custom_margin_audit
  USING (public.has_permission(auth.uid(), 'panel.read.audit'));

-- users.ban is held by moderators: they must not be able to lock an admin out.
SELECT pg_temp.patch_function('public.admin_ban_user(uuid,text,timestamptz)'::regprocedure,
  $a$RAISE EXCEPTION 'cannot ban super admin'; END IF;$a$,
  $b$RAISE EXCEPTION 'cannot ban super admin'; END IF;
  IF EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id)
     AND NOT public.has_role(auth.uid(),'super_admin') THEN
    RAISE EXCEPTION 'only a super admin can ban a staff account' USING ERRCODE = '42501';
  END IF;$b$);

-- 2. Regional pricing --------------------------------------------------------
-- These policies matched the exact role 'admin', so a super admin's edit changed
-- no rows while the page said "Saved", and inactive prices were invisible.
ALTER POLICY "plan_prices admin write" ON public.plan_prices
  USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));
ALTER POLICY "plan_prices public read" ON public.plan_prices
  USING (active = true OR public.is_admin(auth.uid()));
ALTER POLICY "country_map admin write" ON public.country_pricing_map
  USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));
ALTER POLICY "pricing_tiers admin write" ON public.pricing_tiers
  USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

-- The page read purchases and profiles directly; row security limits that to the
-- admin's own rows, so the table was effectively always empty.
CREATE OR REPLACE FUNCTION public.admin_purchases_by_country(_days integer DEFAULT 90)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  PERFORM public.assert_permission('panel.read.revenue');
  RETURN COALESCE((
    SELECT jsonb_agg(to_jsonb(x) ORDER BY x.revenue_inr DESC, x.country) FROM (
      SELECT COALESCE(NULLIF(pr.account_country, ''), 'Unknown') AS country,
             count(*)::int AS count,
             COALESCE(sum(COALESCE(NULLIF(p.paid_amount, 0), NULLIF(public.admin_product_revenue_amount(p.product_id), 0), p.amount, 0)), 0) AS revenue_inr
      FROM public.purchases p
      LEFT JOIN public.profiles pr ON pr.id = p.user_id
      WHERE p.is_test = false
        AND p.created_at > now() - make_interval(days => LEAST(GREATEST(_days, 1), 3650))
        AND p.status IN ('verified','credited','credits_granted','captured','paid','completed','success','succeeded','verified_duplicate_credit','duplicate_verified')
      GROUP BY 1) x), '[]'::jsonb);
END $function$;

-- 3. Users -------------------------------------------------------------------
-- Adds a server-side plan filter (the page used to download up to 1,000 users
-- to filter and 5,000 to count) and stops showing an expired ban as active.
-- _plan has no default, so existing three-argument calls stay unambiguous.
CREATE OR REPLACE FUNCTION public.admin_list_users(_search text, _limit integer, _offset integer, _plan text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _result jsonb; _q text := NULLIF(btrim(COALESCE(_search, '')), '');
BEGIN
  PERFORM public.assert_permission('panel.read.users');
  WITH matched AS (
    SELECT u.id, u.email, u.created_at, u.last_sign_in_at, p.full_name, p.avatar_preset, s.billing_cycle_end,
      CASE
        WHEN s.plan IN ('starter_plus','trader','pro') AND s.billing_cycle_end IS NOT NULL AND s.billing_cycle_end <= now() THEN 'starter'
        ELSE COALESCE(NULLIF(s.plan, 'free'), 'starter')
      END AS plan
    FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    LEFT JOIN public.user_subscriptions s ON s.user_id = u.id
    WHERE _q IS NULL OR u.email ILIKE '%'||_q||'%' OR p.full_name ILIKE '%'||_q||'%' OR u.id::text = _q
  ), filtered AS (
    SELECT * FROM matched
    WHERE _plan IS NULL OR _plan = 'all' OR plan = _plan OR (_plan = 'paid' AND plan <> 'starter')
  ), page AS (
    SELECT * FROM filtered ORDER BY created_at DESC, id LIMIT LEAST(GREATEST(_limit, 1), 5000) OFFSET GREATEST(_offset, 0)
  )
  SELECT jsonb_build_object('total', (SELECT count(*) FROM filtered), 'rows', COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.created_at DESC, t.id), '[]'::jsonb))
  INTO _result FROM (
    SELECT g.id, g.email, g.created_at, g.last_sign_in_at, g.full_name, g.avatar_preset,
      COALESCE(sp.platform, 'unknown') AS signup_platform,
      (b.user_id IS NOT NULL) AS is_banned, b.reason AS ban_reason, g.plan, g.billing_cycle_end AS plan_expires_at,
      COALESCE(GREATEST(0, cb.daily_credits) + GREATEST(0, cb.monthly_credits) + GREATEST(0, cb.topup_credits)
        + CASE WHEN cb.bonus_expires_at IS NULL OR cb.bonus_expires_at > now() THEN GREATEST(0, cb.bonus_credits) ELSE 0 END, 0) AS total_credits,
      (SELECT count(*) FROM public.paper_trades pt WHERE pt.user_id = g.id) AS trade_count,
      (SELECT count(*) FROM public.paper_positions pp WHERE pp.user_id = g.id) AS open_positions,
      EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = g.id) AS is_admin_user
    FROM page g
    LEFT JOIN public.user_signup_platform sp ON sp.user_id = g.id
    LEFT JOIN public.user_bans b ON b.user_id = g.id AND (b.expires_at IS NULL OR b.expires_at > now())
    LEFT JOIN public.user_credit_balances cb ON cb.user_id = g.id
  ) t;
  RETURN _result;
END $function$;
CREATE OR REPLACE FUNCTION public.admin_list_users(_search text DEFAULT NULL, _limit integer DEFAULT 50, _offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT public.admin_list_users(_search, _limit, _offset, NULL::text)
$function$;

-- Row security lets a user read only their own achievements and profile, so the
-- admin drawer showed every other user as Rs 0 with everything locked.
CREATE OR REPLACE FUNCTION public.admin_achievement_state(_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  PERFORM public.assert_permission('panel.read.users');
  RETURN jsonb_build_object(
    'profile', (SELECT jsonb_build_object('highest', highest_achievement_profit, 'current', current_achievement_profit, 'last_recalc', achievement_profit_last_recalc)
                FROM public.profiles WHERE id = _user_id),
    'unlocked', COALESCE((SELECT jsonb_agg(achievement_id) FROM public.user_achievements WHERE user_id = _user_id), '[]'::jsonb));
END $function$;
SELECT pg_temp.patch_function('public.admin_force_unlock_achievement(uuid,text)'::regprocedure,
  $a$ON CONFLICT (user_id, achievement_id) DO NOTHING;$a$,
  $b$ON CONFLICT (user_id, achievement_id) DO NOTHING;
  PERFORM public.write_admin_audit('achievement.unlock', 'user', _user_id::text, jsonb_build_object('achievement', _achievement_id));$b$);
SELECT pg_temp.patch_function('public.admin_reset_achievement(uuid,text)'::regprocedure,
  $a$WHERE user_id = _user_id AND achievement_id = _achievement_id;$a$,
  $b$WHERE user_id = _user_id AND achievement_id = _achievement_id;
  PERFORM public.write_admin_audit('achievement.reset', 'user', _user_id::text, jsonb_build_object('achievement', _achievement_id));$b$);

-- Marking a tester must not claim that unverified purchases were verified.
SELECT pg_temp.patch_function('public.admin_set_tester(uuid,boolean,text)'::regprocedure,
$a$is_test = true,
        verified_server_side = true,
        updated_at = now()$a$, $b$is_test = true,
        updated_at = now()$b$);
-- A missing wallet was created with 10 lakh although every account starts with 1 crore.
SELECT pg_temp.patch_function('public.admin_add_bonus_cash(uuid,text,numeric,text)'::regprocedure,
  $a$GREATEST(0, 1000000 + _amount), 1000000, 'INR'$a$, $b$GREATEST(0, 10000000 + _amount), 10000000, 'INR'$b$);

-- 4. Numbers that were wrong -------------------------------------------------
SELECT pg_temp.patch_function('public.get_admin_dashboard_stats()'::regprocedure,
  $a$(SELECT count(*) FROM public.user_entitlements WHERE plan <> 'starter' AND status = 'active')$a$,
  $b$(SELECT count(*) FROM public.user_entitlements WHERE plan <> 'starter' AND status IN ('active','grace','cancelled') AND (current_period_end IS NULL OR current_period_end > now()))$b$);
SELECT pg_temp.patch_function('public.get_admin_dashboard_stats()'::regprocedure,
  $a$(SELECT count(*) FROM public.purchases) + (SELECT count(*) FROM orphan_revenue)$a$,
  $b$(SELECT count(*) FROM confirmed)$b$);
SELECT pg_temp.patch_function('public.get_admin_dashboard_stats()'::regprocedure,
  $a$(SELECT COALESCE(sum(credits), 0) FROM public.user_credits)$a$,
  $b$(SELECT COALESCE(sum(daily_credits + monthly_credits + topup_credits + CASE WHEN bonus_expires_at IS NULL OR bonus_expires_at > now() THEN bonus_credits ELSE 0 END), 0) FROM public.user_credit_balances)$b$);
SELECT pg_temp.patch_function('public.get_admin_dashboard_stats()'::regprocedure,
  $a$'open_abuse_reports',$a$,
  $b$'order_run_errors_24h', (SELECT count(*) FROM public.order_execution_runs WHERE started_at > now() - interval '24 hours' AND (error_count > 0 OR failed_count > 0 OR status = 'failed')),
      'open_abuse_reports',$b$);
SELECT pg_temp.patch_function('public.admin_statistics_overview()'::regprocedure,
$a$SELECT coalesce(plan, 'starter') AS label, count(*)::int AS count
      FROM user_subscriptions$a$,
$b$SELECT CASE WHEN plan IN ('starter_plus','trader','pro') AND (billing_cycle_end IS NULL OR billing_cycle_end > now()) THEN plan ELSE 'starter' END AS label, count(*)::int AS count
      FROM user_subscriptions$b$);
SELECT pg_temp.patch_function('public.admin_top_credit_users(integer)'::regprocedure,
$a$      COALESCE(s.plan, 'starter') AS plan,$a$,
$b$      CASE WHEN s.plan IN ('starter_plus','trader','pro') AND (s.billing_cycle_end IS NULL OR s.billing_cycle_end > now()) THEN s.plan ELSE 'starter' END AS plan,$b$);
SELECT pg_temp.patch_function('public.admin_credits_summary()'::regprocedure,
$a$SELECT COALESCE(s.plan, 'starter') AS plan, count(*) AS users
      FROM public.user_credit_balances b
      LEFT JOIN public.user_subscriptions s ON s.user_id = b.user_id
      GROUP BY COALESCE(s.plan, 'starter')$a$,
$b$SELECT CASE WHEN s.plan IN ('starter_plus','trader','pro') AND (s.billing_cycle_end IS NULL OR s.billing_cycle_end > now()) THEN s.plan ELSE 'starter' END AS plan, count(*) AS users
      FROM public.user_credit_balances b
      LEFT JOIN public.user_subscriptions s ON s.user_id = b.user_id
      GROUP BY 1$b$);

-- Dashboard, Statistics and Revenue disagreed. purchases.amount holds the number
-- of credits, not money, and Statistics counted it as rupees; Dashboard and
-- Statistics also left out Google Play renewals.
SELECT pg_temp.patch_function('public.admin_statistics_overview()'::regprocedure,
$a$NULLIF(paid_amount, 0),
          NULLIF(amount, 0),
          public.admin_product_revenue_amount(product_id)$a$,
$b$NULLIF(paid_amount, 0),
          NULLIF(public.admin_product_revenue_amount(product_id), 0),
          amount$b$);
SELECT pg_temp.patch_function('public.admin_statistics_overview()'::regprocedure,
$a$SELECT created_at, revenue_amount FROM orphan_rev
    ),$a$,
$b$SELECT created_at, revenue_amount FROM orphan_rev
      UNION ALL
      SELECT r.purchase_time, r.amount FROM play_renewal_revenue r
      WHERE NOT r.is_test AND r.environment = 'production'
        AND NOT EXISTS (SELECT 1 FROM purchase_testers pt WHERE pt.user_id = r.user_id)
        AND NOT EXISTS (SELECT 1 FROM purchases p WHERE p.order_id = r.order_id)
    ),$b$);
SELECT pg_temp.patch_function('public.get_admin_dashboard_stats()'::regprocedure,
$a$SELECT created_at, revenue_amount FROM orphan_revenue
  ), ai_24h AS ($a$,
$b$SELECT created_at, revenue_amount FROM orphan_revenue
    UNION ALL
    SELECT r.purchase_time, r.amount FROM public.play_renewal_revenue r
    WHERE NOT r.is_test AND r.environment = 'production'
      AND NOT EXISTS (SELECT 1 FROM public.purchase_testers pt WHERE pt.user_id = r.user_id)
      AND NOT EXISTS (SELECT 1 FROM public.purchases p WHERE p.order_id = r.order_id)
  ), ai_24h AS ($b$);

-- Moderators and support open the dashboard but may not read revenue.
SELECT pg_temp.patch_function('public.get_admin_dashboard_stats()'::regprocedure,
$a$  RETURN result;$a$,
$b$  IF NOT public.has_permission(auth.uid(), 'panel.read.revenue') THEN
    result := result - 'revenue';
  END IF;
  RETURN result;$b$);
-- Yearly products had no price in the purchase list, so the page showed the
-- credit count as rupees.
SELECT pg_temp.patch_function('public.admin_recent_purchases(integer, boolean, text)'::regprocedure,
$a$ELSE p.paid_amount END) AS paid_amount$a$,
$b$ELSE NULLIF(public.admin_product_revenue_amount(p.product_id), 0) END) AS paid_amount$b$);

-- Moderators and support can now open a user, so they get no phone number;
-- purchase tokens and provider ids never leave the database for anyone.
SELECT pg_temp.patch_function('public.admin_user_detail(uuid)'::regprocedure,
$a$  WHERE u.id = _user_id;

  RETURN result;$a$,
$b$  WHERE u.id = _user_id;

  result := result #- '{entitlement,purchase_token}' #- '{subscription,razorpay_subscription_id}' #- '{subscription,razorpay_customer_id}';
  IF NOT public.is_admin(auth.uid()) THEN
    result := result #- '{profile,contact_number}';
  END IF;
  RETURN result;$b$);
-- role_permissions gives portfolio.reset to super admins only. Waiting crypto
-- orders and GTT triggers survived a reset and later filled against a wallet
-- whose locked cash had been cleared.
SELECT pg_temp.patch_function('public.admin_reset_portfolio(uuid)'::regprocedure,
$a$  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;$a$,
$b$  PERFORM public.assert_permission('portfolio.reset');$b$);
SELECT pg_temp.patch_function('public.admin_reset_portfolio(uuid)'::regprocedure,
$a$SELECT count(*) INTO orders_count FROM public.limit_orders WHERE user_id = _user_id;$a$,
$b$SELECT (SELECT count(*) FROM public.limit_orders WHERE user_id = _user_id)
       + (SELECT count(*) FROM public.crypto_limit_orders WHERE user_id = _user_id) INTO orders_count;
  DELETE FROM public.crypto_limit_orders WHERE user_id = _user_id;
  DELETE FROM public.gtt_orders WHERE user_id = _user_id;$b$);

-- WAU and MAU were counted inside the selected window, so a 1-day view reported
-- "monthly" users for one day. Retention counted people who had not yet had the
-- chance to come back, and treated an old user's first visit in the window as
-- their first ever.
SELECT pg_temp.patch_function('public.admin_analytics_kpis(integer)'::regprocedure,
  $a$  active_events AS ($a$,
  $b$  recent_active AS (
    SELECT user_id, occurred_at FROM public.analytics_events
    WHERE user_id IS NOT NULL AND occurred_at >= now() - interval '30 days'
      AND event_name NOT ILIKE 'daily_reward%'
      AND event_name NOT ILIKE 'reward_claim%'
      AND event_name NOT ILIKE '%_reward_claimed'
  ),
  first_seen AS (
    SELECT user_id, MIN(date_trunc('day', occurred_at)) AS d0
    FROM public.analytics_events WHERE user_id IS NOT NULL GROUP BY user_id
    HAVING MIN(occurred_at) >= now() - (p_days || ' days')::interval
  ),
  active_events AS ($b$);
SELECT pg_temp.patch_function('public.admin_analytics_kpis(integer)'::regprocedure,
  $a$FROM active_events WHERE user_id IS NOT NULL AND occurred_at >= now() - interval '1 day')$a$, $b$FROM recent_active WHERE occurred_at >= now() - interval '1 day')$b$);
SELECT pg_temp.patch_function('public.admin_analytics_kpis(integer)'::regprocedure,
  $a$FROM active_events WHERE user_id IS NOT NULL AND occurred_at >= now() - interval '7 days')$a$, $b$FROM recent_active WHERE occurred_at >= now() - interval '7 days')$b$);
SELECT pg_temp.patch_function('public.admin_analytics_kpis(integer)'::regprocedure,
  $a$FROM active_events WHERE user_id IS NOT NULL AND occurred_at >= now() - interval '30 days')$a$, $b$FROM recent_active WHERE occurred_at >= now() - interval '30 days')$b$);
DO $$
DECLARE _def text := pg_get_functiondef('public.admin_analytics_kpis(integer)'::regprocedure); _n int; _start int; _end int;
BEGIN
  FOREACH _n IN ARRAY ARRAY[1, 7] LOOP
    IF position(format('/* d%s cohort */', _n) IN _def) > 0 THEN CONTINUE; END IF;
    _start := position(format($k$'d%s', ($k$, _n) IN _def);
    _end := position('FROM first_day),0), 0)' IN substr(_def, _start)) + _start - 1 + length('FROM first_day),0), 0)');
    IF _start = 0 OR _end <= _start THEN RAISE EXCEPTION 'retention block d% not found', _n; END IF;
    _def := substr(_def, 1, _start - 1) || format($k$'d%1$s', ( /* d%1$s cohort */
        SELECT COALESCE(AVG(CASE WHEN EXISTS (
          SELECT 1 FROM public.analytics_events e
          WHERE e.user_id = f.user_id AND e.occurred_at >= f.d0 + interval '%1$s day' AND e.occurred_at < f.d0 + interval '%2$s day'
        ) THEN 1.0 ELSE 0 END), 0)::float
        FROM first_seen f WHERE f.d0 + interval '%2$s day' <= now()$k$, _n, _n + 1) || substr(_def, _end);
  END LOOP;
  EXECUTE _def;
END $$;

-- 5. Health ------------------------------------------------------------------
-- device_tokens is readable only by its owner, so the page counted the admin's
-- own devices.
CREATE OR REPLACE FUNCTION public.admin_push_reach()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  PERFORM public.assert_permission('panel.read.dashboard');
  RETURN jsonb_build_object(
    'tokens', (SELECT count(*) FROM public.device_tokens),
    'users', (SELECT count(DISTINCT user_id) FROM public.device_tokens),
    'broadcasts_24h', (SELECT count(*) FROM public.broadcast_notifications WHERE created_at > now() - interval '24 hours'));
END $function$;

-- Scheduled commands can carry keys in their headers. No screen shows them.
SELECT pg_temp.patch_function('public.admin_list_notification_jobs()'::regprocedure,
  'SELECT j.jobid, j.jobname, j.schedule, j.active, j.command,', 'SELECT j.jobid, j.jobname, j.schedule, j.active, NULL::text,');
SELECT pg_temp.patch_function('public.get_order_system_diagnostics()'::regprocedure,
  $a$'active', active, 'command', left(command, 220)))$a$, $b$'active', active))$b$);

-- 6. Audit trail -------------------------------------------------------------
-- Anyone holding the public app key could call this and forge audit entries.
-- Only the admin functions (which run as owner) need it.
REVOKE ALL ON FUNCTION public.write_admin_audit(text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.write_admin_audit(text,text,text,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_audit_actions()
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  PERFORM public.assert_permission('panel.read.audit');
  RETURN ARRAY(SELECT DISTINCT action FROM public.admin_audit_logs ORDER BY action);
END $function$;

-- Settings an admin edits directly left no trace. Scheduled jobs have no
-- signed-in user and are not logged; stored API values are never copied.
CREATE OR REPLACE FUNCTION public.audit_admin_config_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  _old jsonb := CASE WHEN TG_OP = 'INSERT' THEN '{}'::jsonb ELSE to_jsonb(OLD) END;
  _new jsonb := CASE WHEN TG_OP = 'DELETE' THEN '{}'::jsonb ELSE to_jsonb(NEW) END;
  _row jsonb := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  _changes jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NULL; END IF;
  SELECT jsonb_object_agg(k, CASE WHEN TG_TABLE_NAME = 'api_settings' AND k = 'value' THEN '"changed"'::jsonb
           ELSE jsonb_build_object('from', left(_old ->> k, 200), 'to', left(_new ->> k, 200)) END)
    INTO _changes
    FROM jsonb_object_keys(_old || _new) AS k
   WHERE k NOT IN ('updated_at', 'updated_by', 'created_at', 'created_by') AND (_old -> k) IS DISTINCT FROM (_new -> k);
  IF _changes IS NULL THEN RETURN NULL; END IF;
  PERFORM public.write_admin_audit(TG_TABLE_NAME || '.' || lower(TG_OP), TG_TABLE_NAME,
    COALESCE(_row ->> 'key', _row ->> 'symbol', _row ->> 'holiday_date', _row ->> 'id', _row ->> 'country_code'), _changes);
  RETURN NULL;
END $function$;
DO $$
DECLARE _t text;
BEGIN
  FOREACH _t IN ARRAY ARRAY['api_settings','feature_flags','plan_prices','country_pricing_map','promo_campaigns','app_releases','fno_instrument_specs','trading_holidays','ad_system_config'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS audit_admin_change ON public.%I', _t);
    EXECUTE format('CREATE TRIGGER audit_admin_change AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.audit_admin_config_change()', _t);
  END LOOP;
END $$;

-- Health, order diagnostics, schedules and app releases ------------------------
-- "Active now" counted the last sign-in, which stays old while someone uses the
-- app every day. Activity events show who is really there.
CREATE OR REPLACE FUNCTION public.admin_active_users_stats()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  PERFORM public.assert_permission('panel.read.dashboard');
  RETURN (
    SELECT jsonb_build_object(
      'active_5m', count(DISTINCT user_id) FILTER (WHERE occurred_at > now() - interval '5 minutes'),
      'active_1h', count(DISTINCT user_id) FILTER (WHERE occurred_at > now() - interval '1 hour'),
      'active_24h', count(DISTINCT user_id),
      'total', (SELECT count(*) FROM auth.users),
      'as_of', now())
    FROM public.analytics_events
    WHERE occurred_at > now() - interval '24 hours' AND user_id IS NOT NULL);
END $function$;

-- Orders that wait, per symbol, with the last reason they could not be filled.
-- A delisted symbol kept nine orders waiting for months and no screen showed it.
CREATE OR REPLACE FUNCTION public.admin_waiting_orders()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  PERFORM public.assert_permission('panel.read.dashboard');
  RETURN COALESCE((
    SELECT jsonb_agg(to_jsonb(w) ORDER BY w.problem IS NULL, w.orders DESC, w.oldest)
    FROM (
      SELECT o.symbol, count(*)::int AS orders, count(DISTINCT o.user_id)::int AS users, min(o.created_at) AS oldest,
        (SELECT left(e.error, 200) FROM public.order_execution_events e
          WHERE e.symbol = o.symbol AND e.error IS NOT NULL AND e.created_at > now() - interval '1 day'
          ORDER BY e.created_at DESC LIMIT 1) AS problem
      FROM public.limit_orders o
      WHERE o.status IN ('pending', 'open', 'triggered', 'executing')
      GROUP BY o.symbol
    ) w), '[]'::jsonb);
END $function$;

INSERT INTO public.notification_job_meta (job_name, label, description, category) VALUES
  ('notify-market-sessions-weekday-window', 'Market open and close', 'Tells users when the Indian and US markets open and close.', 'market'),
  ('notify-milestones-nightly', 'Milestones', 'Congratulates users who reached a milestone.', 'engagement'),
  ('cleanup-old-notifications', 'Delete old notifications', 'Removes old entries from the notification inbox.', 'cleanup'),
  ('delete-expired-notifications', 'Delete expired notifications', 'Removes notifications whose time is over.', 'cleanup')
ON CONFLICT (job_name) DO NOTHING;

-- Scheduling a release for later switched the current one off at once, so until
-- then nobody saw an update notice and no minimum version applied. A platform can
-- now have one release that is live and one that waits for its date.
DROP INDEX IF EXISTS public.app_releases_one_active_per_platform;
CREATE OR REPLACE FUNCTION public.app_releases_single_active()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF NEW.active THEN
    UPDATE public.app_releases SET active = false, updated_at = now()
     WHERE platform = NEW.platform AND id <> NEW.id AND active
       AND (activation_date > now()) = (NEW.activation_date > now());
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $function$;

-- 7. Grants ------------------------------------------------------------------
DO $$
DECLARE _sig text;
BEGIN
  FOREACH _sig IN ARRAY ARRAY[
    'public.admin_list_user_regions(text,text,integer,integer)', 'public.admin_orphan_revenue()',
    'public.admin_promo_audience_estimate(text[],uuid[])', 'public.admin_user_region_stats()',
    'public.admin_purchases_by_country(integer)', 'public.admin_list_users(text,integer,integer,text)',
    'public.admin_list_users(text,integer,integer)', 'public.admin_achievement_state(uuid)',
    'public.admin_push_reach()', 'public.admin_audit_actions()', 'public.admin_waiting_orders()'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', _sig::regprocedure);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', _sig::regprocedure);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.audit_admin_config_change() FROM PUBLIC, anon, authenticated;

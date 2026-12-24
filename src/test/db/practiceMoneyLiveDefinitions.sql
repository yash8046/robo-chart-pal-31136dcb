-- Test fixture: more functions as they are live on the own Supabase project, read on
-- 24 December 2026. Loaded after fnoLiveDefinitions.sql by practiceMoney.test.ts on a throwaway
-- Postgres. The tables are stand-ins with only the columns these functions read. No data.
-- Do not run it anywhere else.

ALTER TABLE auth.users ADD email text, ADD created_at timestamptz DEFAULT now(), ADD last_sign_in_at timestamptz;
CREATE TABLE public.profiles (id uuid PRIMARY KEY, email text, full_name text, avatar_preset text, country text, contact_number text, gender text, age int,
  preferred_language text, theme_preference text, user_region text, display_currency text, region_chosen_at timestamptz, notification_markets text[],
  notification_timezone text, onboarding_completed boolean, onboarding_completed_at timestamptz);
CREATE TABLE public.user_subscriptions (user_id uuid PRIMARY KEY, daily_reward_streak int, last_daily_claim date);
CREATE TABLE public.user_credit_balances (user_id uuid PRIMARY KEY);
CREATE TABLE public.user_entitlements (user_id uuid PRIMARY KEY);
CREATE TABLE public.user_bans (user_id uuid PRIMARY KEY);
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE TABLE public.user_levels (user_id uuid PRIMARY KEY, level int, xp int, tag text);
CREATE TABLE public.user_streaks (user_id uuid PRIMARY KEY, current_streak int, last_login_date date);
CREATE TABLE public.user_achievements (user_id uuid, achievement_id text, unlocked_at timestamptz);
CREATE TABLE public.user_milestones (user_id uuid, milestone_key text);
CREATE TABLE public.analytics_events (user_id uuid, session_id text, event_name text, occurred_at timestamptz);
CREATE TABLE public.sip_plans (id uuid PRIMARY KEY, user_id uuid, next_run_at timestamptz, next_target_date date, last_execution_at timestamptz,
  last_execution_status text, updated_at timestamptz);
CREATE TABLE public.sip_transactions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sip_id uuid, user_id uuid, symbol text, price numeric, quantity numeric,
  total numeric, action text, reason text, status text, execution_key text UNIQUE, metadata jsonb);
CREATE TABLE public.sip_holdings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, symbol text, asset_type text, avg_price numeric,
  total_qty numeric, total_invested numeric, updated_at timestamptz);

-- Stand-ins for pg_cron and pg_net. net.http_post fails, so a test notices if a job is run.
CREATE SCHEMA cron;
CREATE TABLE cron.job (jobid bigserial PRIMARY KEY, jobname text, schedule text, command text, active boolean DEFAULT true);
CREATE FUNCTION cron.alter_job(job_id bigint, schedule text DEFAULT NULL, command text DEFAULT NULL, database text DEFAULT NULL, username text DEFAULT NULL, active boolean DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$ UPDATE cron.job j SET command = COALESCE($3, j.command), schedule = COALESCE($2, j.schedule), active = COALESCE($6, j.active) WHERE j.jobid = $1 $$;
CREATE SCHEMA net;
CREATE FUNCTION net.http_post(url text, body jsonb DEFAULT '{}', params jsonb DEFAULT '{}', headers jsonb DEFAULT '{}', timeout_milliseconds integer DEFAULT 5000)
RETURNS bigint LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'a test must not call net.http_post'; END $$;
CREATE FUNCTION public.get_cron_secret() RETURNS text LANGUAGE sql AS $$ SELECT 'x' $$;

CREATE OR REPLACE FUNCTION public.admin_trading_leaderboards()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  result jsonb;
BEGIN
  IF NOT is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  WITH
  realized_per_user AS (
    SELECT pt.user_id,
      COALESCE(SUM(pt.pnl), 0) AS realized_pnl,
      COUNT(*) FILTER (WHERE pt.pnl IS NOT NULL AND pt.pnl <> 0) AS closed_trades
    FROM public.paper_trades pt
    GROUP BY pt.user_id
  ),
  realized_30d_per_user AS (
    SELECT pt.user_id, COALESCE(SUM(pt.pnl), 0) AS realized_pnl_30d
    FROM public.paper_trades pt
    WHERE pt.created_at >= now() - interval '30 days'
    GROUP BY pt.user_id
  ),
  unrealized_per_user AS (
    SELECT pp.user_id,
      COALESCE(SUM((pp.current_price - pp.entry_price) * pp.quantity), 0) AS unrealized_pnl,
      COUNT(*) AS open_positions
    FROM public.paper_positions pp
    GROUP BY pp.user_id
  ),
  active_users AS (
    SELECT pt.user_id, COUNT(*) AS trade_count
    FROM public.paper_trades pt
    WHERE pt.created_at >= now() - interval '30 days'
    GROUP BY pt.user_id
    ORDER BY trade_count DESC
    LIMIT 100
  ),
  active_users_named AS (
    SELECT au.user_id,
      au.trade_count,
      (COALESCE(r30.realized_pnl_30d, 0) + COALESCE(u.unrealized_pnl, 0)) AS pnl_30d,
      COALESCE(r30.realized_pnl_30d, 0) AS realized_pnl_30d,
      COALESCE(u.unrealized_pnl, 0) AS unrealized_pnl,
      COALESCE(u.open_positions, 0) AS open_positions,
      p.full_name, p.email
    FROM active_users au
    LEFT JOIN realized_30d_per_user r30 ON r30.user_id = au.user_id
    LEFT JOIN unrealized_per_user u ON u.user_id = au.user_id
    LEFT JOIN public.profiles p ON p.id = au.user_id
    ORDER BY au.trade_count DESC
  ),
  app_active AS (
    SELECT ae.user_id,
           count(DISTINCT ae.session_id)::int AS sessions,
           count(*)::int AS events,
           count(DISTINCT (ae.occurred_at AT TIME ZONE 'Asia/Kolkata')::date)::int AS active_days,
           max(ae.occurred_at) AS last_seen
    FROM public.analytics_events ae
    WHERE ae.user_id IS NOT NULL
      AND ae.occurred_at >= now() - interval '30 days'
      AND ae.event_name NOT ILIKE 'daily_reward%'
      AND ae.event_name NOT ILIKE 'reward_claim%'
      AND ae.event_name NOT ILIKE '%_reward_claimed'
    GROUP BY ae.user_id
    ORDER BY active_days DESC, sessions DESC, events DESC
    LIMIT 100
  ),
  app_active_named AS (
    SELECT aa.user_id, aa.sessions, aa.events, aa.active_days, aa.last_seen,
           p.full_name, p.email, p.gender, p.age,
           COALESCE(ul.level, 1) AS level, COALESCE(ul.xp, 0) AS xp
    FROM app_active aa
    JOIN public.profiles p ON p.id = aa.user_id
    LEFT JOIN public.user_levels ul ON ul.user_id = aa.user_id
    ORDER BY aa.active_days DESC, aa.sessions DESC, aa.events DESC
  ),
  top_symbols AS (
    SELECT pt.symbol, pt.market, COUNT(*) AS trade_count,
      COUNT(DISTINCT pt.user_id) AS user_count,
      COALESCE(SUM(pt.quantity * pt.price), 0) AS volume_inr
    FROM public.paper_trades pt
    WHERE pt.created_at >= now() - interval '30 days'
    GROUP BY pt.symbol, pt.market
    ORDER BY trade_count DESC
    LIMIT 100
  ),
  pnl_per_user AS (
    SELECT
      COALESCE(r.user_id, u.user_id) AS user_id,
      COALESCE(r.realized_pnl, 0) + COALESCE(u.unrealized_pnl, 0) AS total_pnl,
      COALESCE(r.realized_pnl, 0) AS realized_pnl,
      COALESCE(u.unrealized_pnl, 0) AS unrealized_pnl,
      COALESCE(r.closed_trades, 0) AS closed_trades,
      COALESCE(u.open_positions, 0) AS open_positions
    FROM realized_per_user r
    FULL OUTER JOIN unrealized_per_user u ON u.user_id = r.user_id
  ),
  top_profit AS (
    SELECT pu.user_id, pu.total_pnl, pu.realized_pnl, pu.unrealized_pnl,
      pu.closed_trades, pu.open_positions, p.full_name, p.email
    FROM pnl_per_user pu LEFT JOIN public.profiles p ON p.id = pu.user_id
    WHERE pu.total_pnl > 0
    ORDER BY pu.total_pnl DESC
    LIMIT 100
  ),
  top_loss AS (
    SELECT pu.user_id, pu.total_pnl, pu.realized_pnl, pu.unrealized_pnl,
      pu.closed_trades, pu.open_positions, p.full_name, p.email
    FROM pnl_per_user pu LEFT JOIN public.profiles p ON p.id = pu.user_id
    WHERE pu.total_pnl < 0
    ORDER BY pu.total_pnl ASC
    LIMIT 100
  ),
  top_levels AS (
    SELECT ul.user_id, ul.level, ul.xp, ul.tag,
      p.full_name, p.email
    FROM public.user_levels ul
    LEFT JOIN public.profiles p ON p.id = ul.user_id
    ORDER BY ul.level DESC, ul.xp DESC
    LIMIT 100
  ),
  -- Only ACTIVE reward-claim streaks (claim today or yesterday).
  -- Field names preserved so the existing admin UI reads them unchanged.
  top_streaks AS (
    SELECT s.user_id,
      s.daily_reward_streak AS current_streak,
      s.daily_reward_streak AS longest_streak,
      s.last_daily_claim   AS last_login_date,
      p.full_name, p.email
    FROM public.user_subscriptions s
    LEFT JOIN public.profiles p ON p.id = s.user_id
    WHERE s.daily_reward_streak > 0
      AND s.last_daily_claim IS NOT NULL
      AND s.last_daily_claim >= (CURRENT_DATE - INTERVAL '1 day')::date
    ORDER BY s.daily_reward_streak DESC, s.last_daily_claim DESC NULLS LAST
    LIMIT 100
  ),
  recent AS (
    (
      SELECT pt.id, pt.user_id, pt.symbol, pt.side, pt.price, pt.quantity,
        pt.pnl AS realized_pnl, pt.market, pt.currency, pt.created_at,
        'filled'::text AS status, p.full_name, p.email
      FROM public.paper_trades pt
      LEFT JOIN public.profiles p ON p.id = pt.user_id
      ORDER BY pt.created_at DESC
      LIMIT 150
    )
    UNION ALL
    (
      SELECT lo.id, lo.user_id, lo.symbol, lo.side, lo.limit_price AS price, lo.quantity,
        NULL::numeric AS realized_pnl, NULL::text AS market, NULL::text AS currency,
        lo.created_at, 'queued'::text AS status, p.full_name, p.email
      FROM public.limit_orders lo
      LEFT JOIN public.profiles p ON p.id = lo.user_id
      WHERE lo.status = 'pending'
      ORDER BY lo.created_at DESC
      LIMIT 150
    )
  ),
  recent_sorted AS (
    SELECT * FROM recent ORDER BY created_at DESC LIMIT 200
  )
  SELECT jsonb_build_object(
    'most_active',  COALESCE((SELECT jsonb_agg(to_jsonb(active_users_named)) FROM active_users_named), '[]'::jsonb),
    'most_active_app', (
      SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM app_active_named x
    ),
    'top_symbols',  COALESCE((SELECT jsonb_agg(to_jsonb(top_symbols)) FROM top_symbols), '[]'::jsonb),
    'top_profit',   COALESCE((SELECT jsonb_agg(to_jsonb(top_profit)) FROM top_profit), '[]'::jsonb),
    'top_loss',     COALESCE((SELECT jsonb_agg(to_jsonb(top_loss)) FROM top_loss), '[]'::jsonb),
    'top_levels',   COALESCE((SELECT jsonb_agg(to_jsonb(top_levels)) FROM top_levels), '[]'::jsonb),
    'top_streaks',  COALESCE((SELECT jsonb_agg(to_jsonb(top_streaks)) FROM top_streaks), '[]'::jsonb),
    'recent_trades',COALESCE((SELECT jsonb_agg(to_jsonb(recent_sorted)) FROM recent_sorted), '[]'::jsonb),
    'generated_at', to_jsonb(now())
  ) INTO result;
  RETURN result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_user_detail(_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  result jsonb;
  v_streak int;
  v_last date;
BEGIN
  PERFORM public.assert_permission('panel.read.users');

  SELECT COALESCE(daily_reward_streak, 0), last_daily_claim
    INTO v_streak, v_last
  FROM public.user_subscriptions WHERE user_id = _user_id;

  IF v_last IS NULL OR v_last < (CURRENT_DATE - INTERVAL '1 day')::date THEN
    v_streak := 0;
  END IF;

  SELECT jsonb_build_object(
    'user', jsonb_build_object(
      'id', u.id, 'email', u.email, 'created_at', u.created_at, 'last_sign_in_at', u.last_sign_in_at,
      'full_name', p.full_name, 'avatar_preset', p.avatar_preset
    ),
    'profile', jsonb_build_object(
      'country', p.country, 'contact_number', p.contact_number, 'gender', p.gender, 'age', p.age,
      'preferred_language', p.preferred_language, 'theme_preference', p.theme_preference,
      'user_region', p.user_region, 'display_currency', p.display_currency,
      'region_chosen_at', p.region_chosen_at,
      'notification_markets', COALESCE(p.notification_markets, ARRAY[]::text[]),
      'notification_timezone', p.notification_timezone,
      'onboarding_completed', p.onboarding_completed,
      'onboarding_completed_at', p.onboarding_completed_at
    ),
    'subscription', to_jsonb(s.*),
    'credit_balance', to_jsonb(cb.*),
    'entitlement', to_jsonb(e.*),
    'ban', to_jsonb(b.*),
    'roles', COALESCE((SELECT jsonb_agg(role) FROM public.user_roles WHERE user_id = u.id), '[]'::jsonb),
    'stats', jsonb_build_object(
      'trades', (SELECT count(*) FROM public.paper_trades WHERE user_id = u.id),
      'regular_trades', (SELECT count(*) FROM public.paper_trades WHERE user_id = u.id AND (mode IS NULL OR mode <> 'sip')),
      'sip_mode_trades', (SELECT count(*) FROM public.paper_trades WHERE user_id = u.id AND mode = 'sip'),
      'sip_transactions', (SELECT count(*) FROM public.sip_transactions WHERE user_id = u.id AND status = 'success'),
      'positions', (SELECT count(*) FROM public.paper_positions WHERE user_id = u.id),
      'open_orders', (SELECT count(*) FROM public.limit_orders WHERE user_id = u.id AND status IN ('pending','open','executing')),
      'realized_pnl', (SELECT COALESCE(sum(pnl), 0) FROM public.paper_trades WHERE user_id = u.id),
      'unrealized_pnl', (SELECT COALESCE(sum((current_price - entry_price) * quantity), 0) FROM public.paper_positions WHERE user_id = u.id),
      'total_pnl', (
        (SELECT COALESCE(sum(pnl), 0) FROM public.paper_trades WHERE user_id = u.id)
        + (SELECT COALESCE(sum((current_price - entry_price) * quantity), 0) FROM public.paper_positions WHERE user_id = u.id)
      ),
      'total_volume', (SELECT COALESCE(sum(total), 0) FROM public.paper_trades WHERE user_id = u.id),
      'winning_trades', (SELECT count(*) FROM public.paper_trades WHERE user_id = u.id AND pnl > 0),
      'losing_trades', (SELECT count(*) FROM public.paper_trades WHERE user_id = u.id AND pnl < 0)
    ),
    'gamification', jsonb_build_object(
      'xp', COALESCE((SELECT xp FROM public.user_levels WHERE user_id = u.id), 0),
      'level', COALESCE((SELECT level FROM public.user_levels WHERE user_id = u.id), 1),
      'tag', COALESCE((SELECT tag FROM public.user_levels WHERE user_id = u.id), 'Novice'),
      'achievements_unlocked', (SELECT count(*) FROM public.user_achievements WHERE user_id = u.id),
      'achievement_ids', COALESCE((SELECT jsonb_agg(achievement_id ORDER BY unlocked_at DESC) FROM public.user_achievements WHERE user_id = u.id), '[]'::jsonb),
      'current_streak', v_streak,
      'longest_streak', COALESCE((SELECT daily_reward_streak FROM public.user_subscriptions WHERE user_id = u.id), 0),
      'last_login_date', v_last,
      'login_streak', COALESCE((SELECT current_streak FROM public.user_streaks WHERE user_id = u.id), 0),
      'login_last_date', (SELECT last_login_date FROM public.user_streaks WHERE user_id = u.id)
    ),
    'recent_trades', COALESCE((
      SELECT jsonb_agg(row_to_json(t))
      FROM (
        SELECT id, symbol, side, price, quantity, total, pnl, market, currency, mode, created_at
        FROM public.paper_trades
        WHERE user_id = u.id
        ORDER BY created_at DESC
        LIMIT 25
      ) t
    ), '[]'::jsonb),
    'recent_orders', COALESCE((
      SELECT jsonb_agg(row_to_json(o))
      FROM (
        SELECT id, symbol, side, limit_price, quantity, status, created_at, executed_at, expires_at
        FROM public.limit_orders
        WHERE user_id = u.id
        ORDER BY created_at DESC
        LIMIT 15
      ) o
    ), '[]'::jsonb)
  ) INTO result
  FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    LEFT JOIN public.user_subscriptions s ON s.user_id = u.id
    LEFT JOIN public.user_credit_balances cb ON cb.user_id = u.id
    LEFT JOIN public.user_entitlements e ON e.user_id = u.id
    LEFT JOIN public.user_bans b ON b.user_id = u.id
  WHERE u.id = _user_id;

  result := result #- '{entitlement,purchase_token}' #- '{subscription,razorpay_subscription_id}' #- '{subscription,razorpay_customer_id}';
  IF NOT public.is_admin(auth.uid()) THEN
    result := result #- '{profile,contact_number}';
  END IF;
  RETURN result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.email_queue_dispatch()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pgmq.q_auth_emails)
     AND NOT EXISTS (SELECT 1 FROM pgmq.q_transactional_emails) THEN
    BEGIN
      -- Serialize disarm against email_queue_wake on a shared advisory lock, then
      -- re-read under it: an enqueue racing the unschedule either committed (we
      -- see its row and leave the cron) or waits and re-arms after we commit.
      PERFORM pg_catalog.pg_advisory_xact_lock(7700000000000001);
      IF EXISTS (SELECT 1 FROM pgmq.q_auth_emails)
         OR EXISTS (SELECT 1 FROM pgmq.q_transactional_emails) THEN
        RETURN;
      END IF;
      PERFORM cron.unschedule('process-email-queue');
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'email_queue_dispatch: cron unschedule failed: %', SQLERRM;
    END;
    RETURN;
  END IF;

  IF (SELECT retry_after_until FROM public.email_send_state WHERE id = 1) > now() THEN
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := 'https://example.invalid/functions/v1/process-email-queue',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Lovable-Context', 'cron',
      'Authorization', 'Bearer ' || (
        SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'email_queue_service_role_key'
      )
    ),
    body := '{}'::jsonb
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.email_queue_wake()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  -- Runs inside the enqueue transaction; the outer handler guarantees nothing
  -- below can roll back the customer's email. Shared advisory lock serializes
  -- arming against email_queue_dispatch's disarm.
  PERFORM pg_catalog.pg_advisory_xact_lock(7700000000000001);
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-email-queue') THEN
    BEGIN
      PERFORM cron.schedule('process-email-queue', '5 seconds', $cron$ SELECT public.email_queue_dispatch(); $cron$);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'email_queue_wake: cron schedule failed: %', SQLERRM;
    END;
  END IF;

  BEGIN
    PERFORM net.http_post(
      url := 'https://example.invalid/functions/v1/process-email-queue',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Lovable-Context', 'cron',
        'Authorization', 'Bearer ' || (
          SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'email_queue_service_role_key'
        )
      ),
      body := '{}'::jsonb
    );
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'email_queue_wake failed (enqueue preserved): %', SQLERRM;
  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.execute_sip_allocation(_plan_id uuid, _user_id uuid, _market text, _symbol text, _asset_type text, _amount numeric, _price numeric, _quantity numeric, _execution_key text, _next_run_at timestamp with time zone, _next_target_date date DEFAULT NULL::date, _reason text DEFAULT 'Monthly fixed SIP execution'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _balance record;
  _holding record;
  _new_balance numeric;
  _new_invested numeric;
  _new_qty numeric;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RETURN jsonb_build_object('result', 'failed', 'reason', 'Forbidden');
  END IF;

  IF _amount <= 0 OR _price <= 0 OR _quantity <= 0 THEN
    RETURN jsonb_build_object('result', 'failed', 'reason', 'Invalid amount, price, or quantity');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(_execution_key));

  IF EXISTS (SELECT 1 FROM public.sip_transactions WHERE execution_key = _execution_key) THEN
    RETURN jsonb_build_object('result', 'duplicate', 'reason', 'SIP cycle already executed');
  END IF;

  SELECT * INTO _balance
  FROM public.portfolio_balance
  WHERE user_id = _user_id AND market = 'stock'
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.sip_transactions (
      sip_id, user_id, symbol, price, quantity, total, action, reason, status, execution_key, metadata
    ) VALUES (
      _plan_id, _user_id, _symbol, _price, 0, _amount, 'buy', 'Portfolio balance not initialized', 'failed', _execution_key,
      jsonb_build_object('market', _market, 'asset_type', _asset_type)
    );
    UPDATE public.sip_plans
    SET last_execution_at = now(),
        last_execution_status = 'failed_no_balance_row',
        updated_at = now()
    WHERE id = _plan_id AND user_id = _user_id;
    RETURN jsonb_build_object('result', 'failed', 'reason', 'Portfolio balance not initialized');
  END IF;

  IF _balance.balance < _amount THEN
    INSERT INTO public.sip_transactions (
      sip_id, user_id, symbol, price, quantity, total, action, reason, status, execution_key, metadata
    ) VALUES (
      _plan_id, _user_id, _symbol, _price, 0, _amount, 'buy', 'Insufficient balance', 'failed', _execution_key,
      jsonb_build_object('market', _market, 'asset_type', _asset_type, 'available_balance', _balance.balance)
    );

    -- Advance schedule even on insufficient-balance so user isn't permanently stuck on one date
    UPDATE public.sip_plans
    SET next_run_at = _next_run_at,
        next_target_date = COALESCE(_next_target_date, next_target_date),
        last_execution_at = now(),
        last_execution_status = 'insufficient_balance',
        updated_at = now()
    WHERE id = _plan_id AND user_id = _user_id;

    RETURN jsonb_build_object('result', 'failed', 'reason', 'Insufficient balance');
  END IF;

  _new_balance := _balance.balance - _amount;

  UPDATE public.portfolio_balance
  SET balance = _new_balance, updated_at = now()
  WHERE id = _balance.id;

  INSERT INTO public.sip_transactions (
    sip_id, user_id, symbol, price, quantity, total, action, reason, status, execution_key, metadata
  ) VALUES (
    _plan_id, _user_id, _symbol, _price, _quantity, _amount, 'buy', _reason, 'success', _execution_key,
    jsonb_build_object('market', _market, 'asset_type', _asset_type, 'balance_after', _new_balance)
  );

  SELECT * INTO _holding
  FROM public.sip_holdings
  WHERE user_id = _user_id AND symbol = _symbol AND asset_type = _asset_type
  FOR UPDATE;

  IF FOUND THEN
    _new_invested := _holding.total_invested + _amount;
    _new_qty := _holding.total_qty + _quantity;

    UPDATE public.sip_holdings
    SET total_invested = _new_invested,
        total_qty = _new_qty,
        avg_price = _new_invested / NULLIF(_new_qty, 0),
        updated_at = now()
    WHERE id = _holding.id;
  ELSE
    INSERT INTO public.sip_holdings (user_id, symbol, asset_type, avg_price, total_qty, total_invested)
    VALUES (_user_id, _symbol, _asset_type, _price, _quantity, _amount);
  END IF;

  UPDATE public.sip_plans
  SET next_run_at = _next_run_at,
      next_target_date = COALESCE(_next_target_date, next_target_date),
      last_execution_at = now(),
      last_execution_status = 'success',
      updated_at = now()
  WHERE id = _plan_id AND user_id = _user_id;

  RETURN jsonb_build_object(
    'result', 'success',
    'price', _price,
    'quantity', _quantity,
    'amount', _amount,
    'balance_after', _new_balance,
    'next_run_at', _next_run_at,
    'next_target_date', _next_target_date
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.execute_sip_allocation(_plan_id uuid, _user_id uuid, _market text, _symbol text, _asset_type text, _amount numeric, _price numeric, _quantity numeric, _execution_key text, _next_run_at timestamp with time zone, _reason text DEFAULT 'Monthly fixed SIP execution'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _balance record;
  _holding record;
  _new_balance numeric;
  _new_invested numeric;
  _new_qty numeric;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RETURN jsonb_build_object('result', 'failed', 'reason', 'Forbidden');
  END IF;

  IF _amount <= 0 OR _price <= 0 OR _quantity <= 0 THEN
    RETURN jsonb_build_object('result', 'failed', 'reason', 'Invalid amount, price, or quantity');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(_execution_key));

  IF EXISTS (SELECT 1 FROM public.sip_transactions WHERE execution_key = _execution_key) THEN
    RETURN jsonb_build_object('result', 'duplicate', 'reason', 'SIP cycle already executed');
  END IF;

  SELECT * INTO _balance
  FROM public.portfolio_balance
  WHERE user_id = _user_id AND market = 'stock'
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.sip_transactions (
      sip_id, user_id, symbol, price, quantity, total, action, reason, status, execution_key, metadata
    ) VALUES (
      _plan_id, _user_id, _symbol, _price, 0, _amount, 'buy', 'Portfolio balance not initialized', 'failed', _execution_key,
      jsonb_build_object('market', _market, 'asset_type', _asset_type)
    );
    RETURN jsonb_build_object('result', 'failed', 'reason', 'Portfolio balance not initialized');
  END IF;

  IF _balance.balance < _amount THEN
    INSERT INTO public.sip_transactions (
      sip_id, user_id, symbol, price, quantity, total, action, reason, status, execution_key, metadata
    ) VALUES (
      _plan_id, _user_id, _symbol, _price, 0, _amount, 'buy', 'Insufficient balance', 'failed', _execution_key,
      jsonb_build_object('market', _market, 'asset_type', _asset_type, 'available_balance', _balance.balance)
    );

    UPDATE public.sip_plans
    SET next_run_at = _next_run_at, updated_at = now()
    WHERE id = _plan_id AND user_id = _user_id;

    RETURN jsonb_build_object('result', 'failed', 'reason', 'Insufficient balance');
  END IF;

  _new_balance := _balance.balance - _amount;

  UPDATE public.portfolio_balance
  SET balance = _new_balance, updated_at = now()
  WHERE id = _balance.id;

  INSERT INTO public.sip_transactions (
    sip_id, user_id, symbol, price, quantity, total, action, reason, status, execution_key, metadata
  ) VALUES (
    _plan_id, _user_id, _symbol, _price, _quantity, _amount, 'buy', _reason, 'success', _execution_key,
    jsonb_build_object('market', _market, 'asset_type', _asset_type, 'balance_after', _new_balance)
  );

  SELECT * INTO _holding
  FROM public.sip_holdings
  WHERE user_id = _user_id AND symbol = _symbol AND asset_type = _asset_type
  FOR UPDATE;

  IF FOUND THEN
    _new_invested := _holding.total_invested + _amount;
    _new_qty := _holding.total_qty + _quantity;

    UPDATE public.sip_holdings
    SET total_invested = _new_invested,
        total_qty = _new_qty,
        avg_price = _new_invested / NULLIF(_new_qty, 0),
        updated_at = now()
    WHERE id = _holding.id;
  ELSE
    INSERT INTO public.sip_holdings (user_id, symbol, asset_type, avg_price, total_qty, total_invested)
    VALUES (_user_id, _symbol, _asset_type, _price, _quantity, _amount);
  END IF;

  UPDATE public.sip_plans
  SET next_run_at = _next_run_at, updated_at = now()
  WHERE id = _plan_id AND user_id = _user_id;

  RETURN jsonb_build_object(
    'result', 'success',
    'price', _price,
    'quantity', _quantity,
    'amount', _amount,
    'balance_after', _new_balance,
    'next_run_at', _next_run_at
  );
END;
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

CREATE OR REPLACE FUNCTION public.place_limit_sell_order(_user_id uuid, _symbol text, _yahoo_symbol text, _stock_name text, _limit_price numeric, _quantity numeric, _time_in_force text DEFAULT 'DAY'::text, _allow_market_fallback boolean DEFAULT false, _timeout_at timestamp with time zone DEFAULT NULL::timestamp with time zone, _expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _position_qty numeric;
  _pending_qty numeric;
  _available_qty numeric;
  _order public.limit_orders%ROWTYPE;
  _tif text;
BEGIN
  IF auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  IF _limit_price <= 0 OR _quantity <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid_order');
  END IF;

  _tif := COALESCE(NULLIF(upper(_time_in_force), ''), 'DAY');
  IF _tif NOT IN ('DAY','IOC') THEN
    RETURN jsonb_build_object('error', 'invalid_time_in_force');
  END IF;

  SELECT COALESCE(SUM(quantity), 0) INTO _position_qty
  FROM public.paper_positions
  WHERE user_id = _user_id AND market = 'stock' AND upper(symbol) = upper(_symbol);

  SELECT COALESCE(SUM(remaining_quantity), 0) INTO _pending_qty
  FROM public.limit_orders
  WHERE user_id = _user_id
    AND status IN ('pending','open','partially_filled')
    AND side = 'sell'
    AND upper(symbol) = upper(_symbol);

  _available_qty := _position_qty - _pending_qty;

  IF _available_qty < _quantity THEN
    RETURN jsonb_build_object(
      'error', 'insufficient_quantity',
      'requested', _quantity,
      'available', _available_qty
    );
  END IF;

  INSERT INTO public.limit_orders (
    user_id, symbol, yahoo_symbol, stock_name, side, order_type,
    limit_price, quantity, locked_amount, status,
    time_in_force, allow_market_fallback, timeout_at, expires_at,
    remaining_quantity, filled_quantity
  ) VALUES (
    _user_id, upper(_symbol), nullif(_yahoo_symbol, ''), _stock_name,
    'sell', 'limit', _limit_price, _quantity, 0, 'pending',
    _tif, COALESCE(_allow_market_fallback, false), _timeout_at, _expires_at,
    _quantity, 0
  ) RETURNING * INTO _order;

  RETURN jsonb_build_object(
    'result', 'success',
    'order_id', _order.id,
    'time_in_force', _tif
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.place_limit_sell_order(_user_id uuid, _symbol text, _yahoo_symbol text, _stock_name text, _limit_price numeric, _quantity numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _position_qty numeric;
  _pending_qty numeric;
  _available_qty numeric;
  _order public.limit_orders%ROWTYPE;
BEGIN
  IF auth.uid() IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  IF _limit_price <= 0 OR _quantity <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid_order');
  END IF;

  SELECT COALESCE(SUM(quantity), 0) INTO _position_qty
  FROM public.paper_positions
  WHERE user_id = _user_id AND market = 'stock' AND upper(symbol) = upper(_symbol);

  SELECT COALESCE(SUM(quantity), 0) INTO _pending_qty
  FROM public.limit_orders
  WHERE user_id = _user_id AND status = 'pending' AND side = 'sell' AND upper(symbol) = upper(_symbol);

  _available_qty := _position_qty - _pending_qty;

  IF _available_qty < _quantity THEN
    RETURN jsonb_build_object(
      'error', 'insufficient_quantity',
      'requested', _quantity,
      'available', _available_qty
    );
  END IF;

  INSERT INTO public.limit_orders (
    user_id, symbol, yahoo_symbol, stock_name, side, order_type,
    limit_price, quantity, locked_amount, status
  ) VALUES (
    _user_id, upper(_symbol), nullif(_yahoo_symbol, ''), _stock_name,
    'sell', 'limit', _limit_price, _quantity, 0, 'pending'
  ) RETURNING * INTO _order;

  RETURN jsonb_build_object('result', 'success', 'order_id', _order.id);
END;
$function$;


CREATE OR REPLACE FUNCTION public.admin_revenue_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  result jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.revenue');

  WITH priced_purchases AS (
    SELECT
      p.*,
      COALESCE(
        NULLIF(p.paid_amount, 0),
        NULLIF(p.amount, 0),
        CASE p.product_id
          WHEN 'credits_25' THEN 49::numeric
          WHEN 'credits_60' THEN 99::numeric
          WHEN 'credits_150' THEN 199::numeric
          WHEN 'algo_99' THEN 99::numeric
          WHEN 'algo_299' THEN 299::numeric
          WHEN 'algo_499' THEN 499::numeric
          WHEN 'algo_99_yearly' THEN 999::numeric
          WHEN 'algo_299_yearly' THEN 2999::numeric
          WHEN 'algo_499_yearly' THEN 4999::numeric
          WHEN 'base_yearly' THEN 999::numeric
          WHEN 'pro_yearly' THEN 2999::numeric
          WHEN 'elite_yearly' THEN 4999::numeric
          ELSE 0::numeric
        END
      ) AS revenue_amount,
      COALESCE((p.raw_response->>'credits_added')::integer, 0) AS credits_added,
      CASE
        WHEN p.raw_response->>'provider' = 'razorpay' THEN 'razorpay'
        WHEN COALESCE(p.platform, '') IN ('playstore', 'google_play') OR p.purchase_token IS NOT NULL THEN 'google_play'
        ELSE COALESCE(p.platform, 'razorpay')
      END AS provider
    FROM public.purchases p
  ), confirmed_purchases AS (
    SELECT *
    FROM priced_purchases
    WHERE status IN ('verified', 'credited', 'credits_granted', 'captured', 'paid', 'completed', 'success', 'succeeded')
       OR (status = 'credited_pending_verification' AND credits_added > 0)
  ), pending_purchases AS (
    SELECT *
    FROM priced_purchases
    WHERE status IN ('pending_verification', 'verified_pending_credit')
       OR (status = 'credited_pending_verification' AND credits_added <= 0)
  )
  SELECT jsonb_build_object(
    'total_revenue',   COALESCE((SELECT sum(revenue_amount) FROM confirmed_purchases), 0),
    'revenue_30d',     COALESCE((SELECT sum(revenue_amount) FROM confirmed_purchases WHERE purchase_time > now() - interval '30 days'), 0),
    'revenue_7d',      COALESCE((SELECT sum(revenue_amount) FROM confirmed_purchases WHERE purchase_time > now() - interval '7 days'), 0),
    'pending_revenue', COALESCE((SELECT sum(revenue_amount) FROM pending_purchases), 0),
    'total_orders',    (SELECT count(*) FROM confirmed_purchases),
    'paying_users',    (SELECT count(DISTINCT user_id) FROM confirmed_purchases),
    'by_provider', (
      SELECT COALESCE(jsonb_agg(to_jsonb(pv)), '[]'::jsonb) FROM (
        SELECT provider, count(*) AS orders, COALESCE(sum(revenue_amount), 0) AS revenue
        FROM confirmed_purchases
        GROUP BY provider
        ORDER BY revenue DESC
      ) pv
    ),
    'by_product', (
      SELECT COALESCE(jsonb_agg(to_jsonb(p)), '[]'::jsonb) FROM (
        SELECT product_id, type, count(*) AS orders, COALESCE(sum(revenue_amount), 0) AS revenue
        FROM confirmed_purchases
        GROUP BY product_id, type
        ORDER BY revenue DESC
        LIMIT 20
      ) p
    ),
    'plans', (
      SELECT COALESCE(jsonb_agg(to_jsonb(pl)), '[]'::jsonb) FROM (
        SELECT
          plan,
          count(*) AS users,
          COALESCE(sum(CASE plan
            WHEN 'starter_plus' THEN 99::numeric
            WHEN 'trader' THEN 299::numeric
            WHEN 'pro' THEN 499::numeric
            WHEN 'basic' THEN 99::numeric
            WHEN 'elite' THEN 499::numeric
            ELSE 0::numeric
          END), 0) AS monthly_revenue
        FROM public.user_subscriptions
        WHERE plan <> 'starter'
          AND (billing_cycle_end IS NULL OR billing_cycle_end > now())
        GROUP BY plan
        ORDER BY users DESC
      ) pl
    )
  ) INTO result;
  RETURN result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_revenue_summary(_include_test boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  result jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.revenue');

  WITH priced_purchases AS (
    SELECT
      p.*,
      COALESCE(
        NULLIF(p.paid_amount, 0),
        NULLIF(p.amount, 0),
        CASE p.product_id
          WHEN 'credits_25'      THEN 49::numeric
          WHEN 'credits_60'      THEN 99::numeric
          WHEN 'credits_150'     THEN 199::numeric
          WHEN 'algo_99'         THEN 99::numeric
          WHEN 'algo_299'        THEN 299::numeric
          WHEN 'algo_499'        THEN 499::numeric
          WHEN 'algo_99_yearly'  THEN 999::numeric
          WHEN 'algo_299_yearly' THEN 2999::numeric
          WHEN 'algo_499_yearly' THEN 4999::numeric
          WHEN 'base_yearly'     THEN 999::numeric
          WHEN 'pro_yearly'      THEN 2999::numeric
          WHEN 'elite_yearly'    THEN 4999::numeric
          ELSE 0::numeric
        END
      ) AS revenue_amount,
      COALESCE((p.raw_response->>'credits_added')::integer, 0) AS credits_added,
      CASE
        WHEN COALESCE(p.platform, '') IN ('playstore', 'google_play') THEN 'google_play'
        WHEN p.purchase_token IS NOT NULL THEN 'google_play'
        WHEN p.raw_response->>'provider' = 'razorpay' THEN 'razorpay'
        ELSE COALESCE(p.platform, 'razorpay')
      END AS provider_norm,
      (p.is_test = true OR EXISTS (
        SELECT 1 FROM public.purchase_testers pt WHERE pt.user_id = p.user_id
      )) AS is_test_effective
    FROM public.purchases p
  ), scoped AS (
    SELECT * FROM priced_purchases
    WHERE (_include_test OR is_test_effective = false)
  ), confirmed_purchases AS (
    SELECT * FROM scoped
    WHERE status IN ('verified', 'credited', 'credits_granted', 'captured', 'paid', 'completed', 'success', 'succeeded')
       OR (status = 'credited_pending_verification' AND credits_added > 0)
  ), pending_purchases AS (
    SELECT * FROM scoped
    WHERE status IN ('pending_verification', 'verified_pending_credit')
       OR (status = 'credited_pending_verification' AND credits_added <= 0)
  ), test_only AS (
    SELECT revenue_amount AS amt
    FROM priced_purchases
    WHERE is_test_effective = true
  )
  SELECT jsonb_build_object(
    'include_test',    _include_test,
    'total_revenue',   COALESCE((SELECT sum(revenue_amount) FROM confirmed_purchases), 0),
    'revenue_30d',     COALESCE((SELECT sum(revenue_amount) FROM confirmed_purchases WHERE purchase_time > now() - interval '30 days'), 0),
    'revenue_7d',      COALESCE((SELECT sum(revenue_amount) FROM confirmed_purchases WHERE purchase_time > now() - interval '7 days'), 0),
    'pending_revenue', COALESCE((SELECT sum(revenue_amount) FROM pending_purchases), 0),
    'test_revenue',    COALESCE((SELECT sum(amt) FROM test_only), 0),
    'test_orders',     (SELECT count(*) FROM test_only),
    'verified_count',  (SELECT count(*) FROM scoped WHERE verified_server_side = true),
    'total_orders',    (SELECT count(*) FROM confirmed_purchases),
    'paying_users',    (SELECT count(DISTINCT user_id) FROM confirmed_purchases),
    'by_provider', (
      SELECT COALESCE(jsonb_agg(to_jsonb(pv)), '[]'::jsonb) FROM (
        SELECT provider_norm AS provider, count(*) AS orders, COALESCE(sum(revenue_amount),0) AS revenue
        FROM confirmed_purchases GROUP BY provider_norm ORDER BY revenue DESC
      ) pv
    ),
    'by_product', (
      SELECT COALESCE(jsonb_agg(to_jsonb(p)), '[]'::jsonb) FROM (
        SELECT product_id, type, count(*) AS orders, COALESCE(sum(revenue_amount),0) AS revenue
        FROM confirmed_purchases GROUP BY product_id, type ORDER BY revenue DESC LIMIT 20
      ) p
    ),
    'plans', (
      SELECT COALESCE(jsonb_agg(to_jsonb(pl)), '[]'::jsonb) FROM (
        SELECT plan, count(*) AS users,
          COALESCE(sum(CASE plan
            WHEN 'starter_plus' THEN 99::numeric
            WHEN 'trader'       THEN 299::numeric
            WHEN 'pro'          THEN 499::numeric
            WHEN 'basic'        THEN 99::numeric
            WHEN 'elite'        THEN 499::numeric
            ELSE 0::numeric END), 0) AS monthly_revenue
        FROM public.user_subscriptions us
        WHERE plan <> 'starter'
          AND (_include_test
               OR (is_test = false AND NOT EXISTS (
                    SELECT 1 FROM public.purchase_testers pt WHERE pt.user_id = us.user_id
                  )))
          AND (billing_cycle_end IS NULL OR billing_cycle_end > now())
        GROUP BY plan ORDER BY users DESC
      ) pl
    )
  ) INTO result;
  RETURN result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_statistics_overview()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  result jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_admin(v_uid) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  WITH
    total AS (SELECT count(*)::int AS n FROM profiles),
    new_users AS (
      SELECT
        count(*) FILTER (WHERE created_at >= now() - interval '1 day')::int  AS d1,
        count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS d7,
        count(*) FILTER (WHERE created_at >= now() - interval '30 days')::int AS d30
      FROM profiles
    ),
    onboarded AS (
      SELECT count(*) FILTER (WHERE onboarding_completed)::int AS completed,
             count(*)::int AS total
      FROM profiles
    ),
    signups_daily AS (
      SELECT
        to_char(d::date, 'YYYY-MM-DD') AS day,
        coalesce(c.n, 0)::int AS count
      FROM generate_series(
        (now() - interval '29 days')::date,
        now()::date,
        '1 day'::interval
      ) d
      LEFT JOIN (
        SELECT created_at::date AS day, count(*)::int AS n
        FROM profiles
        WHERE created_at >= now() - interval '30 days'
        GROUP BY 1
      ) c ON c.day = d::date
      ORDER BY d
    ),
    by_country AS (
      SELECT coalesce(nullif(trim(country), ''), 'Unknown') AS label,
             count(*)::int AS count
      FROM profiles GROUP BY 1 ORDER BY count DESC LIMIT 20
    ),
    by_gender AS (
      SELECT coalesce(nullif(trim(gender), ''), 'unspecified') AS label,
             count(*)::int AS count
      FROM profiles GROUP BY 1
    ),
    by_region AS (
      SELECT coalesce(user_region, 'INDIA') AS label, count(*)::int AS count
      FROM profiles GROUP BY 1
    ),
    by_currency AS (
      SELECT coalesce(display_currency, 'INR') AS label, count(*)::int AS count
      FROM profiles GROUP BY 1
    ),
    by_theme AS (
      SELECT coalesce(nullif(theme_preference, ''), 'system') AS label, count(*)::int AS count
      FROM profiles GROUP BY 1
    ),
    by_tz AS (
      SELECT coalesce(nullif(notification_timezone, ''), 'Unknown') AS label, count(*)::int AS count
      FROM profiles GROUP BY 1 ORDER BY count DESC LIMIT 15
    ),
    notif_markets AS (
      SELECT m AS label, count(*)::int AS count
      FROM profiles, unnest(coalesce(notification_markets, ARRAY[]::text[])) AS m
      GROUP BY m ORDER BY count DESC
    ),
    active_users AS (
      SELECT
        (SELECT count(DISTINCT user_id)::int FROM paper_trades WHERE created_at >= now() - interval '1 day')   AS dau,
        (SELECT count(DISTINCT user_id)::int FROM paper_trades WHERE created_at >= now() - interval '7 days')  AS wau,
        (SELECT count(DISTINCT user_id)::int FROM paper_trades WHERE created_at >= now() - interval '30 days') AS mau
    ),
    trade_totals AS (
      SELECT
        count(*)::int AS total_trades,
        count(*) FILTER (WHERE created_at >= now() - interval '1 day')::int  AS trades_24h,
        count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS trades_7d
      FROM paper_trades
    ),
    trades_by_market AS (
      SELECT coalesce(market, 'stock') AS label, count(*)::int AS count
      FROM paper_trades GROUP BY 1
    ),
    top_symbols AS (
      SELECT symbol AS label, count(*)::int AS count
      FROM paper_trades
      WHERE created_at >= now() - interval '30 days' AND symbol IS NOT NULL
      GROUP BY symbol ORDER BY count DESC LIMIT 10
    ),
    trades_daily AS (
      SELECT
        to_char(d::date, 'YYYY-MM-DD') AS day,
        coalesce(c.n, 0)::int AS count
      FROM generate_series(
        (now() - interval '29 days')::date,
        now()::date,
        '1 day'::interval
      ) d
      LEFT JOIN (
        SELECT created_at::date AS day, count(*)::int AS n
        FROM paper_trades
        WHERE created_at >= now() - interval '30 days'
        GROUP BY 1
      ) c ON c.day = d::date
      ORDER BY d
    ),
    rev AS (
      SELECT
        coalesce(sum(COALESCE(
          NULLIF(paid_amount, 0),
          NULLIF(amount, 0),
          CASE product_id
            WHEN 'credits_25' THEN 49::numeric
            WHEN 'credits_60' THEN 99::numeric
            WHEN 'credits_150' THEN 199::numeric
            WHEN 'algo_99' THEN 99::numeric
            WHEN 'algo_299' THEN 299::numeric
            WHEN 'algo_499' THEN 499::numeric
            WHEN 'algo_99_yearly' THEN 999::numeric
            WHEN 'algo_299_yearly' THEN 2999::numeric
            WHEN 'algo_499_yearly' THEN 4999::numeric
            WHEN 'base_yearly' THEN 999::numeric
            WHEN 'pro_yearly' THEN 2999::numeric
            WHEN 'elite_yearly' THEN 4999::numeric
            ELSE 0::numeric
          END
        )), 0)::numeric AS lifetime_inr,
        coalesce(sum(COALESCE(
          NULLIF(paid_amount, 0),
          NULLIF(amount, 0),
          CASE product_id
            WHEN 'credits_25' THEN 49::numeric
            WHEN 'credits_60' THEN 99::numeric
            WHEN 'credits_150' THEN 199::numeric
            WHEN 'algo_99' THEN 99::numeric
            WHEN 'algo_299' THEN 299::numeric
            WHEN 'algo_499' THEN 499::numeric
            WHEN 'algo_99_yearly' THEN 999::numeric
            WHEN 'algo_299_yearly' THEN 2999::numeric
            WHEN 'algo_499_yearly' THEN 4999::numeric
            WHEN 'base_yearly' THEN 999::numeric
            WHEN 'pro_yearly' THEN 2999::numeric
            WHEN 'elite_yearly' THEN 4999::numeric
            ELSE 0::numeric
          END
        )) FILTER (WHERE created_at >= now() - interval '30 days'), 0)::numeric AS mtd_inr,
        count(*) FILTER (WHERE created_at >= now() - interval '30 days')::int AS purchases_30d
      FROM purchases
      WHERE coalesce(is_test, false) = false
        AND status IN ('captured', 'paid', 'completed', 'success', 'succeeded', 'verified', 'credited', 'credits_granted')
    ),
    subs AS (
      SELECT coalesce(plan, 'starter') AS label, count(*)::int AS count
      FROM user_subscriptions
      GROUP BY 1
    ),
    levels AS (
      SELECT coalesce(round(avg(level))::int, 1) AS avg_level,
             coalesce(max(level), 1) AS max_level,
             count(*) FILTER (WHERE level >= 10)::int AS lvl_10_plus,
             count(*) FILTER (WHERE level >= 50)::int AS lvl_50_plus
      FROM user_levels
    ),
    credit_stats AS (
      SELECT
        coalesce(sum(daily_credits + monthly_credits + topup_credits + bonus_credits), 0)::bigint AS total_outstanding
      FROM user_credit_balances
    )
  SELECT jsonb_build_object(
    'overview', jsonb_build_object(
      'total_users',     (SELECT n FROM total),
      'new_24h',         (SELECT d1 FROM new_users),
      'new_7d',          (SELECT d7 FROM new_users),
      'new_30d',         (SELECT d30 FROM new_users),
      'onboarded',       (SELECT completed FROM onboarded),
      'onboarded_total', (SELECT total FROM onboarded),
      'dau',             (SELECT dau FROM active_users),
      'wau',             (SELECT wau FROM active_users),
      'mau',             (SELECT mau FROM active_users)
    ),
    'signups_daily',   (SELECT coalesce(jsonb_agg(jsonb_build_object('day', day, 'count', count) ORDER BY day), '[]'::jsonb) FROM signups_daily),
    'by_country',      (SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', count) ORDER BY count DESC), '[]'::jsonb) FROM by_country),
    'by_gender',       (SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', count)), '[]'::jsonb) FROM by_gender),
    'by_region',       (SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', count)), '[]'::jsonb) FROM by_region),
    'by_currency',     (SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', count)), '[]'::jsonb) FROM by_currency),
    'by_theme',        (SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', count)), '[]'::jsonb) FROM by_theme),
    'by_timezone',     (SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', count) ORDER BY count DESC), '[]'::jsonb) FROM by_tz),
    'notification_markets', (SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', count) ORDER BY count DESC), '[]'::jsonb) FROM notif_markets),
    'trading', jsonb_build_object(
      'total',     (SELECT total_trades FROM trade_totals),
      'last_24h',  (SELECT trades_24h   FROM trade_totals),
      'last_7d',   (SELECT trades_7d    FROM trade_totals),
      'by_market', (SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', count)), '[]'::jsonb) FROM trades_by_market),
      'top_symbols', (SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', count) ORDER BY count DESC), '[]'::jsonb) FROM top_symbols),
      'daily',     (SELECT coalesce(jsonb_agg(jsonb_build_object('day', day, 'count', count) ORDER BY day), '[]'::jsonb) FROM trades_daily)
    ),
    'revenue', jsonb_build_object(
      'lifetime_inr',   (SELECT lifetime_inr   FROM rev),
      'mtd_inr',        (SELECT mtd_inr        FROM rev),
      'purchases_30d',  (SELECT purchases_30d  FROM rev),
      'active_subs',    (SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', count) ORDER BY count DESC), '[]'::jsonb) FROM subs)
    ),
    'engagement', jsonb_build_object(
      'avg_level',   (SELECT avg_level   FROM levels),
      'max_level',   (SELECT max_level   FROM levels),
      'lvl_10_plus', (SELECT lvl_10_plus FROM levels),
      'lvl_50_plus', (SELECT lvl_50_plus FROM levels)
    ),
    'credits', jsonb_build_object(
      'outstanding', (SELECT total_outstanding FROM credit_stats)
    ),
    'generated_at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
  ) INTO result;

  RETURN result;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_revenue_summary() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_revenue_summary(boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_statistics_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_revenue_summary() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_revenue_summary(boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_statistics_overview() TO authenticated;
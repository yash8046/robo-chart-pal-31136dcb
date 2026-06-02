-- Admin statistics overview RPC.
-- Returns a single JSON document with cross-cutting product metrics
-- (users, demographics, geography, retention, trading, revenue, engagement).
-- SECURITY DEFINER so admins can read aggregates without per-table grants.

CREATE OR REPLACE FUNCTION public.admin_statistics_overview()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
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
      FROM profiles
      GROUP BY 1
      ORDER BY count DESC
      LIMIT 20
    ),
    by_gender AS (
      SELECT coalesce(nullif(trim(gender), ''), 'unspecified') AS label,
             count(*)::int AS count
      FROM profiles
      GROUP BY 1
    ),
    by_region AS (
      SELECT coalesce(user_region, 'INDIA') AS label,
             count(*)::int AS count
      FROM profiles
      GROUP BY 1
    ),
    by_currency AS (
      SELECT coalesce(display_currency, 'INR') AS label,
             count(*)::int AS count
      FROM profiles
      GROUP BY 1
    ),
    by_theme AS (
      SELECT coalesce(nullif(theme_preference, ''), 'system') AS label,
             count(*)::int AS count
      FROM profiles
      GROUP BY 1
    ),
    by_tz AS (
      SELECT coalesce(nullif(notification_timezone, ''), 'Unknown') AS label,
             count(*)::int AS count
      FROM profiles
      GROUP BY 1
      ORDER BY count DESC
      LIMIT 15
    ),
    notif_markets AS (
      SELECT m AS label, count(*)::int AS count
      FROM profiles, unnest(coalesce(notification_markets, ARRAY[]::text[])) AS m
      GROUP BY m
      ORDER BY count DESC
    ),
    -- Activity (DAU/WAU/MAU) approximated by distinct trader ids
    active_users AS (
      SELECT
        (SELECT count(DISTINCT user_id)::int FROM paper_trades WHERE created_at >= now() - interval '1 day')   AS dau,
        (SELECT count(DISTINCT user_id)::int FROM paper_trades WHERE created_at >= now() - interval '7 days')  AS wau,
        (SELECT count(DISTINCT user_id)::int FROM paper_trades WHERE created_at >= now() - interval '30 days') AS mau
    ),
    -- Trading
    trade_totals AS (
      SELECT
        count(*)::int AS total_trades,
        count(*) FILTER (WHERE created_at >= now() - interval '1 day')::int  AS trades_24h,
        count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS trades_7d
      FROM paper_trades
    ),
    trades_by_market AS (
      SELECT coalesce(market, 'stock') AS label, count(*)::int AS count
      FROM paper_trades
      GROUP BY 1
    ),
    top_symbols AS (
      SELECT symbol AS label, count(*)::int AS count
      FROM paper_trades
      WHERE created_at >= now() - interval '30 days' AND symbol IS NOT NULL
      GROUP BY symbol
      ORDER BY count DESC
      LIMIT 10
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
    -- Revenue (purchases table)
    rev AS (
      SELECT
        coalesce(sum(amount), 0)::numeric AS lifetime_inr,
        coalesce(sum(amount) FILTER (WHERE created_at >= now() - interval '30 days'), 0)::numeric AS mtd_inr,
        count(*) FILTER (WHERE created_at >= now() - interval '30 days')::int AS purchases_30d
      FROM purchases
      WHERE status IN ('captured', 'paid', 'completed', 'success', 'succeeded')
    ),
    -- Subscriptions
    subs AS (
      SELECT coalesce(plan_id, 'unknown') AS label, count(*)::int AS count
      FROM user_subscriptions
      WHERE status IN ('active', 'trialing')
      GROUP BY 1
    ),
    -- Engagement (gamification)
    levels AS (
      SELECT coalesce(round(avg(level))::int, 1) AS avg_level,
             coalesce(max(level), 1) AS max_level,
             count(*) FILTER (WHERE level >= 10)::int AS lvl_10_plus,
             count(*) FILTER (WHERE level >= 50)::int AS lvl_50_plus
      FROM user_levels
    ),
    -- Credit economy
    credit_stats AS (
      SELECT
        coalesce(sum(daily_credits + monthly_credits + lifetime_credits), 0)::bigint AS total_outstanding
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
$$;

GRANT EXECUTE ON FUNCTION public.admin_statistics_overview() TO authenticated;
REVOKE EXECUTE ON FUNCTION public.admin_statistics_overview() FROM anon;
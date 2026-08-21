
DO $do$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.admin_statistics_overview()'::regprocedure);

  -- DAU/WAU/MAU were counting *traders*, not active users. Use real activity
  -- telemetry (reward-claim events excluded) and expose traders separately.
  d := replace(d,
$q$    active_users AS (
      SELECT
        (SELECT count(DISTINCT user_id)::int FROM paper_trades WHERE created_at >= now() - interval '1 day')   AS dau,
        (SELECT count(DISTINCT user_id)::int FROM paper_trades WHERE created_at >= now() - interval '7 days')  AS wau,
        (SELECT count(DISTINCT user_id)::int FROM paper_trades WHERE created_at >= now() - interval '30 days') AS mau
    ),$q$,
$q$    real_activity AS (
      SELECT user_id, occurred_at
      FROM analytics_events
      WHERE user_id IS NOT NULL
        AND occurred_at >= now() - interval '30 days'
        AND event_name NOT ILIKE 'daily_reward%'
        AND event_name NOT ILIKE 'reward_claim%'
        AND event_name NOT ILIKE '%_reward_claimed'
    ),
    active_users AS (
      SELECT
        (SELECT count(DISTINCT user_id)::int FROM real_activity WHERE occurred_at >= now() - interval '1 day')   AS dau,
        (SELECT count(DISTINCT user_id)::int FROM real_activity WHERE occurred_at >= now() - interval '7 days')  AS wau,
        (SELECT count(DISTINCT user_id)::int FROM real_activity)                                                 AS mau,
        (SELECT count(DISTINCT user_id)::int FROM paper_trades WHERE created_at >= now() - interval '1 day')     AS traders_24h,
        (SELECT count(DISTINCT user_id)::int FROM paper_trades WHERE created_at >= now() - interval '7 days')    AS traders_7d,
        (SELECT count(DISTINCT user_id)::int FROM paper_trades WHERE created_at >= now() - interval '30 days')   AS traders_30d
    ),
    reward_today AS (
      SELECT
        coalesce((SELECT reward_claimers FROM admin_daily_stats WHERE day = (now() AT TIME ZONE 'Asia/Kolkata')::date), 0) AS claimers,
        coalesce((SELECT reward_claims    FROM admin_daily_stats WHERE day = (now() AT TIME ZONE 'Asia/Kolkata')::date), 0) AS claims,
        coalesce((SELECT dau              FROM admin_daily_stats WHERE day = (now() AT TIME ZONE 'Asia/Kolkata')::date), 0) AS dau_today,
        coalesce((SELECT new_users        FROM admin_daily_stats WHERE day = (now() AT TIME ZONE 'Asia/Kolkata')::date), 0) AS new_today,
        coalesce((SELECT returning_users  FROM admin_daily_stats WHERE day = (now() AT TIME ZONE 'Asia/Kolkata')::date), 0) AS returning_today
    ),$q$);

  d := replace(d,
$q$      'mau',             (SELECT mau FROM active_users)
    ),$q$,
$q$      'mau',             (SELECT mau FROM active_users),
      'traders_24h',     (SELECT traders_24h FROM active_users),
      'traders_7d',      (SELECT traders_7d  FROM active_users),
      'traders_30d',     (SELECT traders_30d FROM active_users),
      'dau_today',       (SELECT dau_today FROM reward_today),
      'new_today',       (SELECT new_today FROM reward_today),
      'returning_today', (SELECT returning_today FROM reward_today),
      'reward_claimers_today', (SELECT claimers FROM reward_today),
      'reward_claims_today',   (SELECT claims FROM reward_today),
      'stats_day',       to_char((now() AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD'),
      'stats_timezone',  'Asia/Kolkata'
    ),
    'activity_daily', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
               'day', to_char(day, 'YYYY-MM-DD'),
               'dau', dau,
               'new_users', new_users,
               'returning_users', returning_users,
               'reward_claimers', reward_claimers,
               'reward_claims', reward_claims,
               'sessions', sessions,
               'trades', trades
             ) ORDER BY day), '[]'::jsonb)
      FROM admin_daily_stats
      WHERE day > (now() AT TIME ZONE 'Asia/Kolkata')::date - 30
    ),
    'activity_computed_at', (SELECT max(computed_at) FROM admin_daily_stats),$q$);

  EXECUTE d;
END $do$;


DO $do$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.admin_trading_leaderboards()'::regprocedure);

  -- Add a true app-activity leaderboard (sessions/events, reward claims excluded),
  -- joined to the CURRENT profile + level record so names/levels are never stale.
  d := replace(d,
$q$  top_symbols AS ($q$,
$q$  app_active AS (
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
  top_symbols AS ($q$);

  d := replace(d,
$q$    'top_symbols',$q$,
$q$    'most_active_app', (
      SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM app_active_named x
    ),
    'top_symbols',$q$);

  EXECUTE d;
END $do$;

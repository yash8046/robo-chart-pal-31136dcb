DO $do$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.get_admin_dashboard_stats()'::regprocedure);

  d := replace(d,
    $q$'active_24h', (SELECT count(*) FROM auth.users WHERE last_sign_in_at >= now() - interval '24 hours'),$q$,
    $q$'active_24h', (
        SELECT count(DISTINCT ae.user_id)
        FROM public.analytics_events ae
        WHERE ae.user_id IS NOT NULL
          AND ae.occurred_at >= now() - interval '24 hours'
          AND ae.event_name NOT ILIKE 'daily_reward%'
          AND ae.event_name NOT ILIKE 'reward_claim%'
          AND ae.event_name NOT ILIKE '%_reward_claimed'
      ),
      'reward_claimers_24h', (
        SELECT count(DISTINCT cl.user_id)
        FROM public.credit_ledger cl
        WHERE cl.source = 'daily_login_reward'
          AND cl.delta > 0
          AND cl.created_at >= now() - interval '24 hours'
      ),
      'signed_in_24h', (SELECT count(*) FROM auth.users WHERE last_sign_in_at >= now() - interval '24 hours'),
      'signed_in_7d', (SELECT count(*) FROM auth.users WHERE last_sign_in_at >= now() - interval '7 days'),$q$);

  d := replace(d,
    $q$'active_7d',  (SELECT count(*) FROM auth.users WHERE last_sign_in_at >= now() - interval '7 days'),$q$,
    $q$'active_7d', (
        SELECT count(DISTINCT ae.user_id)
        FROM public.analytics_events ae
        WHERE ae.user_id IS NOT NULL
          AND ae.occurred_at >= now() - interval '7 days'
          AND ae.event_name NOT ILIKE 'daily_reward%'
          AND ae.event_name NOT ILIKE 'reward_claim%'
          AND ae.event_name NOT ILIKE '%_reward_claimed'
      ),$q$);

  EXECUTE d;
END $do$;
CREATE OR REPLACE FUNCTION public.admin_analytics_kpis(p_days INTEGER DEFAULT 30)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result JSONB;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin'::app_role)
       OR public.has_role(auth.uid(), 'super_admin'::app_role)
       OR public.has_role(auth.uid(), 'analyst'::app_role)) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  WITH window_events AS (
    SELECT * FROM public.analytics_events
    WHERE occurred_at >= now() - (p_days || ' days')::interval
  ),
  active_events AS (
    SELECT * FROM window_events
    WHERE event_name NOT ILIKE 'daily_reward%'
      AND event_name NOT ILIKE 'reward_claim%'
      AND event_name NOT ILIKE '%_reward_claimed'
  ),
  reward_claims AS (
    SELECT DISTINCT user_id, date_trunc('day', created_at) AS day
    FROM public.credit_ledger
    WHERE source = 'daily_login_reward'
      AND delta > 0
      AND created_at >= now() - (p_days || ' days')::interval
  ),
  daily AS (
    SELECT
      d.day,
      COALESCE(a.dau, 0)      AS dau,
      COALESCE(a.sessions, 0) AS sessions,
      COALESCE(a.page_views,0) AS page_views,
      COALESCE(a.events, 0)   AS events,
      COALESCE(r.claimers, 0) AS reward_claimers
    FROM (
      SELECT DISTINCT date_trunc('day', occurred_at) AS day FROM window_events
      UNION
      SELECT DISTINCT day FROM reward_claims
    ) d
    LEFT JOIN (
      SELECT date_trunc('day', occurred_at) AS day,
             COUNT(DISTINCT user_id) FILTER (WHERE user_id IS NOT NULL) AS dau,
             COUNT(DISTINCT session_id) AS sessions,
             COUNT(*) FILTER (WHERE event_name = 'page_view') AS page_views,
             COUNT(*) AS events
      FROM active_events GROUP BY 1
    ) a ON a.day = d.day
    LEFT JOIN (
      SELECT day, COUNT(DISTINCT user_id) AS claimers FROM reward_claims GROUP BY day
    ) r ON r.day = d.day
    ORDER BY d.day
  ),
  session_durations AS (
    SELECT session_id,
           EXTRACT(EPOCH FROM (MAX(occurred_at) - MIN(occurred_at))) * 1000 AS dur_ms
    FROM active_events
    GROUP BY session_id
  ),
  top_pages AS (
    SELECT path,
           COUNT(*) AS views,
           COUNT(DISTINCT user_id) AS unique_users,
           COALESCE(AVG(NULLIF(duration_ms,0)), 0)::INT AS avg_dwell_ms
    FROM active_events
    WHERE event_name = 'page_view' AND path IS NOT NULL
    GROUP BY path
    ORDER BY views DESC
    LIMIT 20
  ),
  top_events AS (
    SELECT event_name,
           COUNT(*) AS count,
           COUNT(DISTINCT user_id) AS unique_users
    FROM window_events
    WHERE event_name <> 'page_view'
    GROUP BY event_name
    ORDER BY count DESC
    LIMIT 20
  ),
  age_buckets AS (
    SELECT CASE
             WHEN age IS NULL OR age <= 0 OR age > 120 THEN 'Unknown'
             WHEN age < 18 THEN '<18'
             WHEN age < 25 THEN '18-24'
             WHEN age < 35 THEN '25-34'
             WHEN age < 45 THEN '35-44'
             WHEN age < 55 THEN '45-54'
             ELSE '55+'
           END AS bucket,
           COUNT(*) AS users
    FROM public.profiles
    GROUP BY 1
  )
  SELECT jsonb_build_object(
    'window_days', p_days,
    'generated_at', now(),
    'totals', jsonb_build_object(
      'events', (SELECT COUNT(*) FROM window_events),
      'page_views', (SELECT COUNT(*) FROM active_events WHERE event_name = 'page_view'),
      'sessions', (SELECT COUNT(DISTINCT session_id) FROM active_events),
      'unique_users', (SELECT COUNT(DISTINCT user_id) FROM active_events WHERE user_id IS NOT NULL),
      'dau', (SELECT COUNT(DISTINCT user_id) FROM active_events WHERE user_id IS NOT NULL AND occurred_at >= now() - interval '1 day'),
      'wau', (SELECT COUNT(DISTINCT user_id) FROM active_events WHERE user_id IS NOT NULL AND occurred_at >= now() - interval '7 days'),
      'mau', (SELECT COUNT(DISTINCT user_id) FROM active_events WHERE user_id IS NOT NULL AND occurred_at >= now() - interval '30 days'),
      'reward_claimers_today', (SELECT COUNT(DISTINCT user_id) FROM public.credit_ledger WHERE source = 'daily_login_reward' AND delta > 0 AND created_at >= now() - interval '1 day'),
      'reward_claimers_window', (SELECT COUNT(DISTINCT user_id) FROM reward_claims),
      'reward_claims_window', (SELECT COUNT(*) FROM reward_claims),
      'avg_session_ms', (SELECT COALESCE(AVG(dur_ms),0)::BIGINT FROM session_durations),
      'median_session_ms', (SELECT COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY dur_ms),0)::BIGINT FROM session_durations),
      'avg_events_per_session', (SELECT COALESCE(COUNT(*)::FLOAT / NULLIF(COUNT(DISTINCT session_id),0),0) FROM active_events),
      'bounce_rate', (
        SELECT COALESCE(
          COUNT(*) FILTER (WHERE evt_count = 1)::FLOAT / NULLIF(COUNT(*),0),
          0)
        FROM (
          SELECT session_id, COUNT(*) AS evt_count
          FROM active_events
          WHERE event_name = 'page_view'
          GROUP BY session_id
        ) s
      )
    ),
    'age_groups', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('bucket', bucket, 'users', users) ORDER BY
        CASE bucket WHEN '<18' THEN 1 WHEN '18-24' THEN 2 WHEN '25-34' THEN 3
                    WHEN '35-44' THEN 4 WHEN '45-54' THEN 5 WHEN '55+' THEN 6 ELSE 7 END)
      FROM age_buckets), '[]'::jsonb),
    'age_total_users', (SELECT COALESCE(SUM(users),0) FROM age_buckets),
    'daily', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'day', day, 'dau', dau, 'sessions', sessions,
        'page_views', page_views, 'events', events, 'reward_claimers', reward_claimers
      )) FROM daily), '[]'::jsonb),
    'top_pages', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'path', path, 'views', views, 'unique_users', unique_users, 'avg_dwell_ms', avg_dwell_ms
      )) FROM top_pages), '[]'::jsonb),
    'top_events', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'event_name', event_name, 'count', count, 'unique_users', unique_users
      )) FROM top_events), '[]'::jsonb),
    'platforms', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('platform', COALESCE(platform,'unknown'), 'sessions', s))
      FROM (
        SELECT platform, COUNT(DISTINCT session_id) AS s
        FROM active_events GROUP BY platform ORDER BY s DESC
      ) p
    ), '[]'::jsonb),
    'retention', jsonb_build_object(
      'd1', (
        WITH first_day AS (
          SELECT user_id, MIN(date_trunc('day', occurred_at)) AS d0
          FROM active_events WHERE user_id IS NOT NULL GROUP BY user_id
        ), returning_d1 AS (
          SELECT f.user_id FROM first_day f
          JOIN active_events e ON e.user_id = f.user_id
          WHERE date_trunc('day', e.occurred_at) = f.d0 + interval '1 day'
          GROUP BY f.user_id
        )
        SELECT COALESCE(
          (SELECT COUNT(*) FROM returning_d1)::FLOAT
          / NULLIF((SELECT COUNT(*) FROM first_day),0), 0)
      ),
      'd7', (
        WITH first_day AS (
          SELECT user_id, MIN(date_trunc('day', occurred_at)) AS d0
          FROM active_events WHERE user_id IS NOT NULL GROUP BY user_id
        ), returning_d7 AS (
          SELECT f.user_id FROM first_day f
          JOIN active_events e ON e.user_id = f.user_id
          WHERE date_trunc('day', e.occurred_at) = f.d0 + interval '7 days'
          GROUP BY f.user_id
        )
        SELECT COALESCE(
          (SELECT COUNT(*) FROM returning_d7)::FLOAT
          / NULLIF((SELECT COUNT(*) FROM first_day),0), 0)
      )
    )
  ) INTO result;

  RETURN result;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_credit_ledger_daily_reward
  ON public.credit_ledger (created_at DESC)
  WHERE source = 'daily_login_reward';
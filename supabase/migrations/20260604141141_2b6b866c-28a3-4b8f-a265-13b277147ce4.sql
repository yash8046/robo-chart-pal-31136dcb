
-- Product analytics: per-user event stream with sessions, page views, dwell time
CREATE TABLE IF NOT EXISTS public.analytics_events (
  id            BIGSERIAL PRIMARY KEY,
  user_id       UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  session_id   TEXT NOT NULL,
  event_name   TEXT NOT NULL,
  path         TEXT,
  referrer     TEXT,
  duration_ms  INTEGER,
  platform     TEXT,
  app_version  TEXT,
  properties   JSONB NOT NULL DEFAULT '{}'::jsonb,
  occurred_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT ON public.analytics_events TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.analytics_events_id_seq TO authenticated;
GRANT ALL ON public.analytics_events TO service_role;
GRANT ALL ON SEQUENCE public.analytics_events_id_seq TO service_role;

ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;

-- Authenticated users can only insert their own events (or anonymous with NULL user_id matching their auth.uid is null check)
CREATE POLICY "Users insert own analytics events"
  ON public.analytics_events FOR INSERT TO authenticated
  WITH CHECK (user_id IS NULL OR user_id = auth.uid());

-- Only admins/analysts can read raw events
CREATE POLICY "Admins read analytics events"
  ON public.analytics_events FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'super_admin'::app_role)
    OR public.has_role(auth.uid(), 'analyst'::app_role)
  );

-- Indexes for time-series aggregations
CREATE INDEX IF NOT EXISTS idx_analytics_events_occurred_at  ON public.analytics_events (occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_events_user_time    ON public.analytics_events (user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_events_event_time   ON public.analytics_events (event_name, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_events_session      ON public.analytics_events (session_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_analytics_events_path_time    ON public.analytics_events (path, occurred_at DESC) WHERE path IS NOT NULL;

-- Aggregated KPI function: returns DAU/WAU/MAU + sessions + page views + avg session duration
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
  daily AS (
    SELECT
      date_trunc('day', occurred_at) AS day,
      COUNT(DISTINCT user_id) FILTER (WHERE user_id IS NOT NULL) AS dau,
      COUNT(DISTINCT session_id) AS sessions,
      COUNT(*) FILTER (WHERE event_name = 'page_view') AS page_views,
      COUNT(*) AS events
    FROM window_events
    GROUP BY 1
    ORDER BY 1
  ),
  session_durations AS (
    SELECT session_id,
           EXTRACT(EPOCH FROM (MAX(occurred_at) - MIN(occurred_at))) * 1000 AS dur_ms
    FROM window_events
    GROUP BY session_id
  ),
  top_pages AS (
    SELECT path,
           COUNT(*) AS views,
           COUNT(DISTINCT user_id) AS unique_users,
           COALESCE(AVG(NULLIF(duration_ms,0)), 0)::INT AS avg_dwell_ms
    FROM window_events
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
  )
  SELECT jsonb_build_object(
    'window_days', p_days,
    'generated_at', now(),
    'totals', jsonb_build_object(
      'events', (SELECT COUNT(*) FROM window_events),
      'page_views', (SELECT COUNT(*) FROM window_events WHERE event_name = 'page_view'),
      'sessions', (SELECT COUNT(DISTINCT session_id) FROM window_events),
      'unique_users', (SELECT COUNT(DISTINCT user_id) FROM window_events WHERE user_id IS NOT NULL),
      'dau', (SELECT COUNT(DISTINCT user_id) FROM window_events WHERE user_id IS NOT NULL AND occurred_at >= now() - interval '1 day'),
      'wau', (SELECT COUNT(DISTINCT user_id) FROM window_events WHERE user_id IS NOT NULL AND occurred_at >= now() - interval '7 days'),
      'mau', (SELECT COUNT(DISTINCT user_id) FROM window_events WHERE user_id IS NOT NULL AND occurred_at >= now() - interval '30 days'),
      'avg_session_ms', (SELECT COALESCE(AVG(dur_ms),0)::BIGINT FROM session_durations),
      'median_session_ms', (SELECT COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY dur_ms),0)::BIGINT FROM session_durations),
      'avg_events_per_session', (SELECT COALESCE(COUNT(*)::FLOAT / NULLIF(COUNT(DISTINCT session_id),0),0) FROM window_events),
      'bounce_rate', (
        SELECT COALESCE(
          COUNT(*) FILTER (WHERE evt_count = 1)::FLOAT / NULLIF(COUNT(*),0),
          0)
        FROM (
          SELECT session_id, COUNT(*) AS evt_count
          FROM window_events
          WHERE event_name = 'page_view'
          GROUP BY session_id
        ) s
      )
    ),
    'daily', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'day', day, 'dau', dau, 'sessions', sessions,
        'page_views', page_views, 'events', events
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
        FROM window_events GROUP BY platform ORDER BY s DESC
      ) p
    ), '[]'::jsonb),
    'retention', jsonb_build_object(
      'd1', (
        WITH first_day AS (
          SELECT user_id, MIN(date_trunc('day', occurred_at)) AS d0
          FROM window_events WHERE user_id IS NOT NULL GROUP BY user_id
        ), returning_d1 AS (
          SELECT f.user_id FROM first_day f
          JOIN window_events e ON e.user_id = f.user_id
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
          FROM window_events WHERE user_id IS NOT NULL GROUP BY user_id
        ), returning_d7 AS (
          SELECT f.user_id FROM first_day f
          JOIN window_events e ON e.user_id = f.user_id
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

REVOKE ALL ON FUNCTION public.admin_analytics_kpis(INTEGER) FROM public;
GRANT EXECUTE ON FUNCTION public.admin_analytics_kpis(INTEGER) TO authenticated;

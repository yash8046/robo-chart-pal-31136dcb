
-- ── 1. Indexes that the statistics/leaderboard queries actually need ──────────
CREATE INDEX IF NOT EXISTS idx_profiles_created_at ON public.profiles (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_paper_trades_created_at ON public.paper_trades (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_levels_rank ON public.user_levels (level DESC, xp DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_events_day_user
  ON public.analytics_events (occurred_at, user_id)
  WHERE user_id IS NOT NULL;

-- ── 2. Daily snapshot table ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.admin_daily_stats (
  day               date PRIMARY KEY,
  dau               integer NOT NULL DEFAULT 0,
  new_users         integer NOT NULL DEFAULT 0,
  returning_users   integer NOT NULL DEFAULT 0,
  reward_claimers   integer NOT NULL DEFAULT 0,
  reward_claims     integer NOT NULL DEFAULT 0,
  sessions          integer NOT NULL DEFAULT 0,
  events            integer NOT NULL DEFAULT 0,
  trades            integer NOT NULL DEFAULT 0,
  traders           integer NOT NULL DEFAULT 0,
  computed_at       timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.admin_daily_stats TO authenticated;
GRANT ALL ON public.admin_daily_stats TO service_role;
ALTER TABLE public.admin_daily_stats ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read daily stats" ON public.admin_daily_stats;
CREATE POLICY "Admins read daily stats"
  ON public.admin_daily_stats FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));

COMMENT ON TABLE public.admin_daily_stats IS
  'Idempotent daily aggregates for the admin statistics page. Day boundary = Asia/Kolkata. Recomputed by rollup_admin_daily_stats().';

-- ── 3. Idempotent rollup ──────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.rollup_admin_daily_stats(p_days integer DEFAULT 3)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_from date := ((now() AT TIME ZONE 'Asia/Kolkata')::date - GREATEST(COALESCE(p_days, 3), 1) + 1);
  v_to   date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_rows integer := 0;
BEGIN
  WITH days AS (
    SELECT d::date AS day FROM generate_series(v_from, v_to, '1 day'::interval) d
  ),
  -- Real activity only: reward-claim telemetry never counts as "active".
  active AS (
    SELECT (occurred_at AT TIME ZONE 'Asia/Kolkata')::date AS day,
           user_id, session_id
    FROM public.analytics_events
    WHERE occurred_at >= (v_from::timestamp AT TIME ZONE 'Asia/Kolkata')
      AND event_name NOT ILIKE 'daily_reward%'
      AND event_name NOT ILIKE 'reward_claim%'
      AND event_name NOT ILIKE '%_reward_claimed'
  ),
  active_agg AS (
    SELECT day,
           count(DISTINCT user_id) FILTER (WHERE user_id IS NOT NULL)::int AS dau,
           count(DISTINCT session_id)::int AS sessions,
           count(*)::int AS events
    FROM active GROUP BY day
  ),
  signups AS (
    SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS day, id
    FROM public.profiles
    WHERE created_at >= (v_from::timestamp AT TIME ZONE 'Asia/Kolkata')
  ),
  signup_agg AS (SELECT day, count(*)::int AS n FROM signups GROUP BY day),
  returning_agg AS (
    SELECT a.day, count(DISTINCT a.user_id)::int AS n
    FROM active a
    JOIN public.profiles p ON p.id = a.user_id
    WHERE a.user_id IS NOT NULL
      AND (p.created_at AT TIME ZONE 'Asia/Kolkata')::date < a.day
    GROUP BY a.day
  ),
  rewards AS (
    SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS day, user_id
    FROM public.credit_ledger
    WHERE source = 'daily_login_reward' AND delta > 0
      AND created_at >= (v_from::timestamp AT TIME ZONE 'Asia/Kolkata')
  ),
  reward_agg AS (
    SELECT day, count(DISTINCT user_id)::int AS claimers, count(*)::int AS claims
    FROM rewards GROUP BY day
  ),
  trades AS (
    SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS day, user_id
    FROM public.paper_trades
    WHERE created_at >= (v_from::timestamp AT TIME ZONE 'Asia/Kolkata')
  ),
  trade_agg AS (
    SELECT day, count(*)::int AS n, count(DISTINCT user_id)::int AS traders
    FROM trades GROUP BY day
  )
  INSERT INTO public.admin_daily_stats AS t
    (day, dau, new_users, returning_users, reward_claimers, reward_claims, sessions, events, trades, traders, computed_at)
  SELECT d.day,
         COALESCE(aa.dau, 0), COALESCE(sa.n, 0), COALESCE(ra.n, 0),
         COALESCE(rw.claimers, 0), COALESCE(rw.claims, 0),
         COALESCE(aa.sessions, 0), COALESCE(aa.events, 0),
         COALESCE(ta.n, 0), COALESCE(ta.traders, 0), now()
  FROM days d
  LEFT JOIN active_agg    aa ON aa.day = d.day
  LEFT JOIN signup_agg    sa ON sa.day = d.day
  LEFT JOIN returning_agg ra ON ra.day = d.day
  LEFT JOIN reward_agg    rw ON rw.day = d.day
  LEFT JOIN trade_agg     ta ON ta.day = d.day
  ON CONFLICT (day) DO UPDATE SET
    dau = EXCLUDED.dau,
    new_users = EXCLUDED.new_users,
    returning_users = EXCLUDED.returning_users,
    reward_claimers = EXCLUDED.reward_claimers,
    reward_claims = EXCLUDED.reward_claims,
    sessions = EXCLUDED.sessions,
    events = EXCLUDED.events,
    trades = EXCLUDED.trades,
    traders = EXCLUDED.traders,
    computed_at = now();

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows;
END;
$function$;

REVOKE ALL ON FUNCTION public.rollup_admin_daily_stats(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rollup_admin_daily_stats(integer) TO service_role;

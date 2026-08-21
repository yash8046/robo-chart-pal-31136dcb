
-- Backfill history once (idempotent).
DO $do$
DECLARE v date;
BEGIN
  -- backfill in yearly-safe chunks; function upserts so re-running is safe
  PERFORM public.rollup_admin_daily_stats(400);
END $do$;

-- Refresh today's numbers hourly (cheap: 2-day window, indexed).
SELECT cron.unschedule('rollup-admin-daily-stats-hourly')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'rollup-admin-daily-stats-hourly');
SELECT cron.schedule(
  'rollup-admin-daily-stats-hourly',
  '25 * * * *',
  $$ SELECT public.rollup_admin_daily_stats(2); $$
);

-- Nightly correction pass just after IST midnight (18:45 UTC = 00:15 IST).
SELECT cron.unschedule('rollup-admin-daily-stats-nightly')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'rollup-admin-daily-stats-nightly');
SELECT cron.schedule(
  'rollup-admin-daily-stats-nightly',
  '45 18 * * *',
  $$ SELECT public.rollup_admin_daily_stats(8); $$
);

-- Admin read API: snapshots only, no full-table recomputation at page load.
CREATE OR REPLACE FUNCTION public.admin_daily_stats_series(p_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_days integer := LEAST(GREATEST(COALESCE(p_days, 30), 1), 365);
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'timezone', 'Asia/Kolkata',
    'today', to_char(v_today, 'YYYY-MM-DD'),
    'today_stats', (
      SELECT to_jsonb(s) FROM public.admin_daily_stats s WHERE s.day = v_today
    ),
    'yesterday_stats', (
      SELECT to_jsonb(s) FROM public.admin_daily_stats s WHERE s.day = v_today - 1
    ),
    'series', (
      SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.day), '[]'::jsonb)
      FROM (
        SELECT * FROM public.admin_daily_stats
        WHERE day > v_today - v_days AND day <= v_today
      ) x
    ),
    'freshness', (SELECT max(computed_at) FROM public.admin_daily_stats)
  ) INTO result;

  RETURN result;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_daily_stats_series(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_daily_stats_series(integer) TO authenticated;

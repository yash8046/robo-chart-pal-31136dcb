-- 1. F&O orders and GTTs on commodities are checked until MCX closes at 23:30 IST.
--    The two minute jobs stopped at 15:30, so a stop-loss on gold did nothing in the evening.
-- 2. After-market orders and expiry settlement get their jobs in the project this runs in.
--    A copied database has no pg_cron jobs, so after-market orders were never placed there.
-- Safe to run twice.
-- APPLYING THIS FILE SWITCHES THE JOBS ON. Deploy fno-check-orders, gtt-eval, amo-release
-- and fno-settle-expiries first.
--
-- Undo: SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname IN
--   ('amo-release','fno-settle-expiries-close','fno-settle-expiries-catchup');

-- Commodities have no row in fno_instrument_specs: their terms come from the exchange feed.
CREATE OR REPLACE FUNCTION public.fno_evening_instrument(_symbol text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT NOT EXISTS (SELECT 1 FROM public.fno_instrument_specs s WHERE s.symbol = _symbol AND s.exchange IN ('NSE', 'BSE'));
$function$;

-- NSE and BSE from 09:15 to 15:30 as before; from 09:00 to 23:31 only for commodity orders.
-- The minute after 23:30 ends the day orders.
CREATE OR REPLACE FUNCTION public.fno_dispatch_order_tick()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE local_time timestamp := now() AT TIME ZONE 'Asia/Kolkata'; endpoint text; request_id bigint;
BEGIN
  PERFORM public.fno_sync_order_schedule();
  IF extract(isodow FROM local_time) > 5 OR local_time::time < time '09:00' OR local_time::time >= time '23:31' THEN RETURN NULL; END IF;
  IF (local_time::time < time '09:15' OR local_time::time >= time '15:31')
     AND NOT EXISTS (SELECT 1 FROM public.fno_orders o WHERE o.status IN ('pending', 'open') AND public.fno_evening_instrument(o.instrument)) THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM public.trading_holidays WHERE holiday_date = local_time::date AND exchange IN ('NSE', 'BSE') AND is_full_day) THEN RETURN NULL; END IF;
  SELECT callback_url INTO endpoint FROM public.fno_order_worker_config WHERE id = true;
  IF endpoint IS NULL THEN RETURN NULL; END IF;
  SELECT net.http_post(
    url := endpoint,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.get_cron_secret()),
    body := '{}'::jsonb,
    timeout_milliseconds := 50000
  ) INTO request_id;
  RETURN request_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fno_sync_order_schedule()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE needed boolean; jid bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('fno_order_schedule'));
  SELECT EXISTS(SELECT 1 FROM public.fno_orders WHERE status IN ('pending','open'))
      OR EXISTS(SELECT 1 FROM public.fno_order_events WHERE status IN ('pending','sending') AND attempts < 3) INTO needed;
  SELECT jobid INTO jid FROM cron.job WHERE jobname = 'fno-check-orders';
  IF needed AND jid IS NULL AND EXISTS(SELECT 1 FROM public.fno_order_worker_config WHERE callback_url IS NOT NULL) THEN
    -- 03:00 to 18:59 UTC covers 09:00 to 23:31 IST; the function itself checks the minute.
    PERFORM cron.schedule('fno-check-orders', '* 3-18 * * 1-5', 'SELECT public.fno_dispatch_order_tick();');
  ELSIF NOT needed AND jid IS NOT NULL THEN
    PERFORM cron.unschedule(jid);
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.gtt_sync_eval_schedule()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE needed boolean; jid bigint; endpoint text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('gtt_eval_schedule'));
  SELECT EXISTS(SELECT 1 FROM public.gtt_orders WHERE status = 'active') INTO needed;
  SELECT jobid INTO jid FROM cron.job WHERE jobname = 'gtt-eval';
  -- Each project calls its own functions.
  SELECT regexp_replace(callback_url, '/fno-check-orders/?$', '/gtt-eval') INTO endpoint
    FROM public.fno_order_worker_config WHERE callback_url ~ '/fno-check-orders/?$' LIMIT 1;
  IF needed AND jid IS NULL AND endpoint IS NOT NULL THEN
    PERFORM cron.schedule('gtt-eval', '* 3-18 * * 1-5', format($job$
      SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.get_cron_secret()),
        body := '{}'::jsonb,
        timeout_milliseconds := 50000
      ) WHERE (now() AT TIME ZONE 'Asia/Kolkata')::time BETWEEN time '09:15' AND time '15:30'
         OR ((now() AT TIME ZONE 'Asia/Kolkata')::time BETWEEN time '09:00' AND time '23:30'
             AND EXISTS (SELECT 1 FROM public.gtt_orders g WHERE g.status = 'active' AND public.fno_evening_instrument(g.instrument)));
    $job$, endpoint));
  ELSIF NOT needed AND jid IS NOT NULL THEN
    PERFORM cron.unschedule(jid);
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.fno_evening_instrument(text), public.fno_dispatch_order_tick(), public.fno_sync_order_schedule(), public.gtt_sync_eval_schedule() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fno_evening_instrument(text), public.fno_dispatch_order_tick(), public.fno_sync_order_schedule(), public.gtt_sync_eval_schedule() TO service_role;

DO $do$
DECLARE base text; job record;
BEGIN
  -- Jobs that already run keep their old hours otherwise.
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('gtt-eval', 'fno-check-orders');
  PERFORM public.gtt_sync_eval_schedule();
  PERFORM public.fno_sync_order_schedule();

  SELECT regexp_replace(callback_url, '/fno-check-orders/?$', '') INTO base
    FROM public.fno_order_worker_config WHERE callback_url ~ '/fno-check-orders/?$' LIMIT 1;
  IF base IS NULL THEN
    RAISE EXCEPTION 'fno_order_worker_config.callback_url is not set, so the project address is unknown';
  END IF;
  IF COALESCE(length(public.get_cron_secret()), 0) < 16 THEN
    RAISE EXCEPTION 'api_settings.cron_secret is missing, the functions would refuse the jobs';
  END IF;

  FOR job IN SELECT * FROM (VALUES
    ('amo-release', '42,50 3 * * 1-5', 'amo-release',
      $w$SELECT 1 FROM public.fno_orders WHERE amo_status = 'parked' AND status = 'pending'$w$),
    ('fno-settle-expiries-close', '20 10 * * 1-5', 'fno-settle-expiries',
      $w$SELECT 1 FROM public.fno_settlement_candidates(NULL, 1)$w$),
    ('fno-settle-expiries-catchup', '50 3 * * 1-5', 'fno-settle-expiries',
      $w$SELECT 1 FROM public.fno_settlement_candidates(NULL, 1)$w$)
  ) AS j(name, schedule, function_name, needed)
  LOOP
    PERFORM cron.schedule(job.name, job.schedule, format($cmd$
      SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.get_cron_secret()),
        body := '{}'::jsonb,
        timeout_milliseconds := 55000
      ) WHERE EXISTS (%s);
    $cmd$, base || '/' || job.function_name, job.needed));
  END LOOP;
END $do$;

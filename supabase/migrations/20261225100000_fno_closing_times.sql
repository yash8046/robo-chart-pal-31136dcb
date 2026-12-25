-- NSE and BSE derivatives trade until 15:45 IST since 7 December 2026, and MCX until 23:55 while the US
-- is on winter time. The two minute jobs stopped at 15:30 and 23:30, so a stop-loss or limit order did
-- nothing in the last minutes. The functions themselves check the exact closing time of each exchange.
-- Safe to run twice. Deploy fno-check-orders and gtt-eval first.
--
-- Undo: run the two functions from 20261224160000_commodity_hours_and_fno_jobs.sql again.

CREATE OR REPLACE FUNCTION public.fno_dispatch_order_tick()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE local_time timestamp := now() AT TIME ZONE 'Asia/Kolkata'; endpoint text; request_id bigint;
BEGIN
  PERFORM public.fno_sync_order_schedule();
  IF extract(isodow FROM local_time) > 5 OR local_time::time < time '09:00' OR local_time::time >= time '23:56' THEN RETURN NULL; END IF;
  -- The minute after the close ends the day orders.
  IF (local_time::time < time '09:15' OR local_time::time >= time '15:46')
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
      ) WHERE (now() AT TIME ZONE 'Asia/Kolkata')::time BETWEEN time '09:15' AND time '15:45'
         OR ((now() AT TIME ZONE 'Asia/Kolkata')::time BETWEEN time '09:00' AND time '23:55'
             AND EXISTS (SELECT 1 FROM public.gtt_orders g WHERE g.status = 'active' AND public.fno_evening_instrument(g.instrument)));
    $job$, endpoint));
  ELSIF NOT needed AND jid IS NOT NULL THEN
    PERFORM cron.unschedule(jid);
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.fno_dispatch_order_tick(), public.gtt_sync_eval_schedule() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fno_dispatch_order_tick(), public.gtt_sync_eval_schedule() TO service_role;

-- A GTT job that already runs keeps its old hours otherwise.
DO $do$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'gtt-eval';
  PERFORM public.gtt_sync_eval_schedule();
END;
$do$;

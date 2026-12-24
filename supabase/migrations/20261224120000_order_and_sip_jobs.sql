-- Schedules the limit order and SIP jobs in the project this runs in. Safe to run twice.
-- APPLYING THIS FILE SWITCHES THE JOBS ON. Deploy execute-limit-orders and sip-cron first.
--
-- A copied database has no pg_cron jobs. Without them limit orders never fill or end,
-- SIPs do not buy, and every change to a crypto SIP fails: its trigger
-- (arm_crypto_sip_dispatch) copies the command of 'sip-india-execution' and raises an
-- error when that job is missing.
--
-- Undo: SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname IN
--   ('execute-limit-orders-hourly-24x7','sip-us-execution');
-- Keep 'sip-india-execution' while crypto SIPs exist. To pause it, use cron.alter_job(jobid, active := false).

DO $do$
DECLARE base text; job record;
BEGIN
  -- Each project calls its own functions; this row holds its address.
  SELECT regexp_replace(callback_url, '/fno-check-orders/?$', '') INTO base
    FROM public.fno_order_worker_config WHERE callback_url ~ '/fno-check-orders/?$' LIMIT 1;
  IF base IS NULL THEN
    RAISE EXCEPTION 'fno_order_worker_config.callback_url is not set, so the project address is unknown';
  END IF;
  IF COALESCE(length(public.get_cron_secret()), 0) < 16 THEN
    RAISE EXCEPTION 'api_settings.cron_secret is missing, the functions would refuse the jobs';
  END IF;

  FOR job IN SELECT * FROM (VALUES
    ('execute-limit-orders-hourly-24x7', '*/5 * * * *', 'execute-limit-orders', 'cron',
      $w$SELECT 1 FROM public.limit_orders WHERE status IN ('pending','open','triggered')$w$),
    ('sip-india-execution', '*/10 3-10 * * 1-5', 'sip-cron', 'cron-india',
      $w$SELECT 1 FROM public.sip_plans WHERE status = 'active' AND next_run_at <= now()$w$),
    ('sip-us-execution', '*/10 13-21 * * 1-5', 'sip-cron', 'cron-us',
      $w$SELECT 1 FROM public.sip_plans WHERE status = 'active' AND next_run_at <= now()$w$)
  ) AS j(name, schedule, function_name, source, needed)
  LOOP
    -- Calls the function only when there is something to do.
    PERFORM cron.schedule(job.name, job.schedule, format($cmd$
      SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.get_cron_secret()),
        body := '{"source":"%s"}'::jsonb,
        timeout_milliseconds := 55000
      ) WHERE EXISTS (%s);
    $cmd$, base || '/' || job.function_name, job.source, job.needed));
  END LOOP;

  -- Crypto SIPs also run at weekends; this arms 'sip-crypto-due' for the next one.
  PERFORM public.arm_crypto_sip_dispatch();
END $do$;

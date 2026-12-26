-- Two checks for Google Play purchases on the own project:
--   retry-pending-purchases-every-15min   asks Google again about purchases that could not be confirmed
--   reconcile-play-subscriptions-hourly   renews, pauses or ends plans the way Google reports them
-- Without them a renewed plan ends in the app although the customer has paid, and an ended one stays.
-- Needs the secret GOOGLE_PLAY_SERVICE_ACCOUNT_JSON. Google decides; no plan is changed while it does not answer.
-- Own project only: Lovable Cloud has both jobs. Safe to run twice.
-- APPLYING THIS FILE SWITCHES THE TWO JOBS ON.
--
-- Undo: SELECT cron.unschedule(jobname) FROM cron.job
--        WHERE jobname IN ('retry-pending-purchases-every-15min', 'reconcile-play-subscriptions-hourly');

DO $do$
DECLARE
  base text;
  job record;
BEGIN
  SELECT regexp_replace(callback_url, '/fno-check-orders/?$', '') INTO base
    FROM public.fno_order_worker_config WHERE callback_url ~ '/fno-check-orders/?$' LIMIT 1;
  IF base IS NULL THEN
    RAISE EXCEPTION 'fno_order_worker_config.callback_url is not set, so the project address is unknown';
  END IF;

  FOR job IN SELECT * FROM (VALUES
    ('retry-pending-purchases-every-15min', '*/15 * * * *', 'retry-pending-purchases',
      $w$SELECT 1 FROM public.google_play_purchases WHERE purchase_state IN ('pending_verification', 'credited_pending_verification')$w$),
    ('reconcile-play-subscriptions-hourly', '7 * * * *', 'reconcile-play-subscriptions',
      $w$SELECT 1 FROM public.google_play_purchases WHERE product_type = 'subs'$w$)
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

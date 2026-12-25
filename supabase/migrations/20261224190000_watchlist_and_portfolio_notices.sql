-- Optional: messages about big moves in the user's own watchlist and practice portfolio.
-- Settings shows a switch for both, but a copied database has no job that sends them.
-- Twice in the Indian session and once in the US session, only for moves of 3% or more, only to users whose switch is on.
-- Safe to run twice. Deploy send-push, notify-watchlist-movers and notify-portfolio-movers first.
--
-- Undo: SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname IN ('notify-watchlist-movers','notify-portfolio-movers');
DO $do$
DECLARE base text; job record;
BEGIN
  SELECT regexp_replace(callback_url, '/fno-check-orders/?$', '') INTO base
    FROM public.fno_order_worker_config WHERE callback_url ~ '/fno-check-orders/?$' LIMIT 1;
  IF base IS NULL THEN
    RAISE EXCEPTION 'fno_order_worker_config.callback_url is not set, so the project address is unknown';
  END IF;
  FOR job IN SELECT * FROM (VALUES
    -- 11:15 and 14:15 in India; 21:15 in India, which is the late morning in New York
    ('notify-watchlist-movers', '45 5,8,15 * * 1-5'),
    ('notify-portfolio-movers', '45 5,8,15 * * 1-5')
  ) AS j(name, schedule)
  LOOP
    PERFORM cron.schedule(job.name, job.schedule, format($cmd$
      SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.get_cron_secret()),
        body := '{}'::jsonb,
        timeout_milliseconds := 55000
      );
    $cmd$, base || '/' || job.name));
  END LOOP;
END $do$;

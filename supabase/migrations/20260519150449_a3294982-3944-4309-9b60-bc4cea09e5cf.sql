-- 1. Cron schedule fixes
SELECT cron.alter_job(
  job_id := (SELECT jobid FROM cron.job WHERE jobname = 'execute-limit-orders-production'),
  schedule := '*/5 3-9,13-20 * * 1-5'
);
SELECT cron.alter_job(
  job_id := (SELECT jobid FROM cron.job WHERE jobname = 'process-email-queue'),
  schedule := '*/15 * * * *'
);
SELECT cron.alter_job(
  job_id := (SELECT jobid FROM cron.job WHERE jobname = 'backfill-stock-fundamentals-every-30min'),
  schedule := '0 */6 * * *'
);
SELECT cron.alter_job(
  job_id := (SELECT jobid FROM cron.job WHERE jobname = 'retry-pending-google-play-purchases'),
  schedule := '0 3-20 * * *'
);

-- 2. Cleanup functions with correct column names
CREATE OR REPLACE FUNCTION public.cleanup_order_execution_events()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  SET LOCAL session_replication_role = replica;
  DELETE FROM public.order_execution_events WHERE created_at < now() - interval '3 days';
  DELETE FROM public.order_execution_runs   WHERE started_at < now() - interval '7 days';
END;
$$;

CREATE OR REPLACE FUNCTION public.cleanup_cron_job_run_details()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = cron, public
AS $$
BEGIN
  DELETE FROM cron.job_run_details WHERE start_time < now() - interval '2 days';
END;
$$;

CREATE OR REPLACE FUNCTION public.cleanup_pg_net_responses()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = net, public
AS $$
BEGIN
  DELETE FROM net._http_response WHERE created < now() - interval '1 day';
END;
$$;

-- 3. Schedule pg_net cleanup daily (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cleanup-pg-net-responses-daily') THEN
    PERFORM cron.schedule(
      'cleanup-pg-net-responses-daily',
      '20 1 * * *',
      $cron$ SELECT public.cleanup_pg_net_responses(); $cron$
    );
  END IF;
END $$;

-- 4. Run cleanups immediately to reclaim space now
SELECT public.cleanup_order_execution_events();
SELECT public.cleanup_cron_job_run_details();
SELECT public.cleanup_pg_net_responses();
-- Nightly cleanup of bloated log tables
SELECT cron.schedule(
  'cleanup-cron-job-run-details',
  '0 1 * * *',
  $$ DELETE FROM cron.job_run_details WHERE start_time < now() - interval '3 days'; $$
);

SELECT cron.schedule(
  'cleanup-order-execution-events',
  '5 1 * * *',
  $$ DELETE FROM public.order_execution_events WHERE created_at < now() - interval '30 days'; $$
);

SELECT cron.schedule(
  'cleanup-order-execution-runs',
  '10 1 * * *',
  $$ DELETE FROM public.order_execution_runs WHERE started_at < now() - interval '30 days'; $$
);

SELECT cron.schedule(
  'cleanup-stock-logo-fetch-logs',
  '15 1 * * *',
  $$ DELETE FROM public.stock_logo_fetch_logs WHERE created_at < now() - interval '7 days'; $$
);

-- Immediate one-time prune to reclaim space now
DELETE FROM cron.job_run_details WHERE start_time < now() - interval '3 days';
DELETE FROM public.order_execution_events WHERE created_at < now() - interval '30 days';
DELETE FROM public.order_execution_runs WHERE started_at < now() - interval '30 days';
DELETE FROM public.stock_logo_fetch_logs WHERE created_at < now() - interval '7 days';
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Remove any prior schedule with same name (idempotent)
DO $$
BEGIN
  PERFORM cron.unschedule('retry-pending-purchases-every-5min');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

SELECT cron.schedule(
  'retry-pending-purchases-every-5min',
  '*/5 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://wfqgedgfwyfnqporblww.supabase.co/functions/v1/retry-pending-purchases',
    headers := '{"Content-Type":"application/json","apikey":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndmcWdlZGdmd3lmbnFwb3JibHd3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NzAxMjIsImV4cCI6MjA4OTU0NjEyMn0.763HUnZTSp9wR1tgnGXGVCsbmtqYF46mIQaHzQOeOtU"}'::jsonb,
    body := '{"limit":50}'::jsonb
  );
  $$
);

-- Also drain immediately on first install by attempting one run
SELECT net.http_post(
  url := 'https://wfqgedgfwyfnqporblww.supabase.co/functions/v1/retry-pending-purchases',
  headers := '{"Content-Type":"application/json","apikey":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndmcWdlZGdmd3lmbnFwb3JibHd3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NzAxMjIsImV4cCI6MjA4OTU0NjEyMn0.763HUnZTSp9wR1tgnGXGVCsbmtqYF46mIQaHzQOeOtU"}'::jsonb,
  body := '{"limit":50}'::jsonb
);
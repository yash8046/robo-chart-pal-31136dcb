DO $$
BEGIN
  PERFORM cron.unschedule('notify-watchlist-movers-hourly');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

SELECT cron.schedule(
  'notify-watchlist-movers-hourly',
  '45 4,5,6,7,8,9,14,15,16,17,18,19,20 * * 1-5',
  $$ SELECT net.http_post(
    url:='https://wfqgedgfwyfnqporblww.supabase.co/functions/v1/notify-watchlist-movers',
    headers:='{"Content-Type":"application/json","apikey":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndmcWdlZGdmd3lmbnFwb3JibHd3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NzAxMjIsImV4cCI6MjA4OTU0NjEyMn0.763HUnZTSp9wR1tgnGXGVCsbmtqYF46mIQaHzQOeOtU"}'::jsonb,
    body:='{}'::jsonb
  ); $$
);

INSERT INTO public.notification_job_meta (job_name, label, description, category)
VALUES ('notify-watchlist-movers-hourly', 'Watchlist Movers', 'Push when a watchlist stock moves ±3% or more during market hours.', 'watchlist')
ON CONFLICT (job_name) DO UPDATE
  SET label = EXCLUDED.label, description = EXCLUDED.description, category = EXCLUDED.category, updated_at = now();
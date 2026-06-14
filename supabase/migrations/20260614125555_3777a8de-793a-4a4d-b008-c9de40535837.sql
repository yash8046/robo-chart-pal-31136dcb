
-- Hourly portfolio movers push during IN + US market hours (weekdays UTC).
-- IST market 09:15–15:30 ≈ 03:45–10:00 UTC; US market 09:30–16:00 ET ≈ 14:30–21:00 UTC (DST varies).
SELECT cron.schedule(
  'notify-portfolio-movers-hourly',
  '15 4,5,6,7,8,9,14,15,16,17,18,19,20 * * 1-5',
  $$ SELECT net.http_post(
    url:='https://wfqgedgfwyfnqporblww.supabase.co/functions/v1/notify-portfolio-movers',
    headers:='{"Content-Type":"application/json","apikey":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndmcWdlZGdmd3lmbnFwb3JibHd3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NzAxMjIsImV4cCI6MjA4OTU0NjEyMn0.763HUnZTSp9wR1tgnGXGVCsbmtqYF46mIQaHzQOeOtU"}'::jsonb,
    body:='{}'::jsonb
  ); $$
);

INSERT INTO public.notification_job_meta (job_name, label, description, category)
VALUES ('notify-portfolio-movers-hourly', 'Portfolio Movers', 'Push when a user holding moves ±3% or more.', 'portfolio')
ON CONFLICT (job_name) DO UPDATE
  SET label = EXCLUDED.label, description = EXCLUDED.description, category = EXCLUDED.category, updated_at = now();

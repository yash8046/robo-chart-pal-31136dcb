-- Reschedule SIP cron jobs to sweep every 10 minutes during market hours.
-- Previous schedule fired BEFORE the per-plan next_run_at (which is set to market-open),
-- so plans appeared "not yet due" at cron time and were skipped until the next day.

DO $$ BEGIN PERFORM cron.unschedule('sip-india-execution'); EXCEPTION WHEN OTHERS THEN NULL; END $$;
DO $$ BEGIN PERFORM cron.unschedule('sip-us-execution');    EXCEPTION WHEN OTHERS THEN NULL; END $$;

-- India NSE: 09:15 – 15:30 IST  =  03:45 – 10:00 UTC, Mon–Fri.
-- Sweep every 10 minutes from 03:30 to 10:10 UTC for a safe buffer.
SELECT cron.schedule(
  'sip-india-execution',
  '*/10 3-10 * * 1-5',
  $cmd$
  select net.http_post(
    url := 'https://wfqgedgfwyfnqporblww.supabase.co/functions/v1/sip-cron',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'apikey','eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndmcWdlZGdmd3lmbnFwb3JibHd3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NzAxMjIsImV4cCI6MjA4OTU0NjEyMn0.763HUnZTSp9wR1tgnGXGVCsbmtqYF46mIQaHzQOeOtU',
      'Authorization','Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndmcWdlZGdmd3lmbnFwb3JibHd3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NzAxMjIsImV4cCI6MjA4OTU0NjEyMn0.763HUnZTSp9wR1tgnGXGVCsbmtqYF46mIQaHzQOeOtU',
      'x-cron-secret', public.get_cron_secret()
    ),
    body := '{"source":"cron-india"}'::jsonb
  );
  $cmd$
);

-- US NYSE/NASDAQ: 09:30 – 16:00 ET ≈ 14:30 – 21:00 UTC (winter) / 13:30 – 20:00 UTC (summer DST).
-- Sweep every 10 min across the widest possible window.
SELECT cron.schedule(
  'sip-us-execution',
  '*/10 13-21 * * 1-5',
  $cmd$
  select net.http_post(
    url := 'https://wfqgedgfwyfnqporblww.supabase.co/functions/v1/sip-cron',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'apikey','eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndmcWdlZGdmd3lmbnFwb3JibHd3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NzAxMjIsImV4cCI6MjA4OTU0NjEyMn0.763HUnZTSp9wR1tgnGXGVCsbmtqYF46mIQaHzQOeOtU',
      'Authorization','Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndmcWdlZGdmd3lmbnFwb3JibHd3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NzAxMjIsImV4cCI6MjA4OTU0NjEyMn0.763HUnZTSp9wR1tgnGXGVCsbmtqYF46mIQaHzQOeOtU',
      'x-cron-secret', public.get_cron_secret()
    ),
    body := '{"source":"cron-us"}'::jsonb
  );
  $cmd$
);

-- Clear the stale "market_closed" status on any active plans whose next_run_at
-- has already passed today, so the next cron sweep picks them up cleanly.
UPDATE public.sip_plans
SET last_execution_status = NULL
WHERE status = 'active'
  AND last_execution_at IS NULL
  AND last_execution_status = 'market_closed'
  AND next_run_at <= now();

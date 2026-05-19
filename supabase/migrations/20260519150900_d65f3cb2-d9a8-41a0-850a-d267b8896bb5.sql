
-- Email queue: every 30min, only during active hours (3-20 UTC = ~8:30 IST to 1:30 IST next day)
SELECT cron.unschedule('process-email-queue');
SELECT cron.schedule('process-email-queue', '*/30 3-20 * * *',
  $$ SELECT net.http_post(
    url:='https://wfqgedgfwyfnqporblww.supabase.co/functions/v1/process-email-queue',
    headers:='{"Content-Type":"application/json","apikey":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndmcWdlZGdmd3lmbnFwb3JibHd3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NzAxMjIsImV4cCI6MjA4OTU0NjEyMn0.763HUnZTSp9wR1tgnGXGVCsbmtqYF46mIQaHzQOeOtU"}'::jsonb,
    body:='{}'::jsonb
  ); $$);

-- Credit reconciliation: weekdays only, active hours
SELECT cron.unschedule('reconcile-credit-balances-hourly');
SELECT cron.schedule('reconcile-credit-balances-hourly', '7 3-20 * * 1-5',
  $$ SELECT net.http_post(
    url:='https://wfqgedgfwyfnqporblww.supabase.co/functions/v1/reconcile-credit-balances',
    headers:='{"Content-Type":"application/json","apikey":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndmcWdlZGdmd3lmbnFwb3JibHd3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NzAxMjIsImV4cCI6MjA4OTU0NjEyMn0.763HUnZTSp9wR1tgnGXGVCsbmtqYF46mIQaHzQOeOtU"}'::jsonb,
    body:='{}'::jsonb
  ); $$);

-- AI rate limits: every 6 hours instead of hourly
SELECT cron.unschedule('cleanup-ai-rate-limits-hourly');
SELECT cron.schedule('cleanup-ai-rate-limits-6h', '23 */6 * * *',
  $$ SELECT net.http_post(
    url:='https://wfqgedgfwyfnqporblww.supabase.co/functions/v1/cleanup-ai-rate-limits',
    headers:='{"Content-Type":"application/json","apikey":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndmcWdlZGdmd3lmbnFwb3JibHd3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NzAxMjIsImV4cCI6MjA4OTU0NjEyMn0.763HUnZTSp9wR1tgnGXGVCsbmtqYF46mIQaHzQOeOtU"}'::jsonb,
    body:='{}'::jsonb
  ); $$);

-- Stock fundamentals backfill: weekdays only (markets closed weekends)
SELECT cron.unschedule('backfill-stock-fundamentals-every-30min');
SELECT cron.schedule('backfill-stock-fundamentals-6h-weekday', '0 */6 * * 1-5',
  $$ SELECT net.http_post(
    url:='https://wfqgedgfwyfnqporblww.supabase.co/functions/v1/backfill-stock-fundamentals',
    headers:='{"Content-Type":"application/json","apikey":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndmcWdlZGdmd3lmbnFwb3JibHd3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NzAxMjIsImV4cCI6MjA4OTU0NjEyMn0.763HUnZTSp9wR1tgnGXGVCsbmtqYF46mIQaHzQOeOtU"}'::jsonb,
    body:='{}'::jsonb
  ); $$);

-- Google Play retry: every 2h weekdays during active hours
SELECT cron.unschedule('retry-pending-google-play-purchases');
SELECT cron.schedule('retry-pending-google-play-purchases', '0 3-20/2 * * 1-5',
  $$ SELECT net.http_post(
    url:='https://wfqgedgfwyfnqporblww.supabase.co/functions/v1/retry-pending-google-play-purchases',
    headers:='{"Content-Type":"application/json","apikey":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndmcWdlZGdmd3lmbnFwb3JibHd3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NzAxMjIsImV4cCI6MjA4OTU0NjEyMn0.763HUnZTSp9wR1tgnGXGVCsbmtqYF46mIQaHzQOeOtU"}'::jsonb,
    body:='{}'::jsonb
  ); $$);

-- Crypto movers weekend: reduce 5→2 runs/day
SELECT cron.unschedule('notify-crypto-movers-weekend');
SELECT cron.schedule('notify-crypto-movers-weekend', '30 5,13 * * 0,6',
  $$ SELECT net.http_post(
    url:='https://wfqgedgfwyfnqporblww.supabase.co/functions/v1/notify-crypto-movers',
    headers:='{"Content-Type":"application/json","apikey":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndmcWdlZGdmd3lmbnFwb3JibHd3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NzAxMjIsImV4cCI6MjA4OTU0NjEyMn0.763HUnZTSp9wR1tgnGXGVCsbmtqYF46mIQaHzQOeOtU"}'::jsonb,
    body:='{}'::jsonb
  ); $$);

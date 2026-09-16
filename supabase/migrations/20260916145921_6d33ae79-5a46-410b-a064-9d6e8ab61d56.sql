
SELECT cron.schedule('purge-account-deletions-daily', '20 3 * * *',
  $$ SELECT net.http_post(
    url:='https://wfqgedgfwyfnqporblww.supabase.co/functions/v1/purge-account-deletions',
    headers:='{"Content-Type":"application/json","apikey":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndmcWdlZGdmd3lmbnFwb3JibHd3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NzAxMjIsImV4cCI6MjA4OTU0NjEyMn0.763HUnZTSp9wR1tgnGXGVCsbmtqYF46mIQaHzQOeOtU"}'::jsonb,
    body:='{}'::jsonb
  ); $$);

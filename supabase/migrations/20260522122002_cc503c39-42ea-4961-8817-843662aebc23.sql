
-- 1) Ensure a CRON_SECRET exists in api_settings (regenerate-safe)
INSERT INTO public.api_settings (key, value, category, description, is_secret)
SELECT 'cron_secret', encode(gen_random_bytes(32), 'hex'), 'cron', 'Shared secret for pg_cron -> edge function authorization', true
WHERE NOT EXISTS (SELECT 1 FROM public.api_settings WHERE key = 'cron_secret');

-- 2) SECURITY DEFINER helper so pg_cron (postgres role) can read the secret without touching vault
CREATE OR REPLACE FUNCTION public.get_cron_secret()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT value FROM public.api_settings WHERE key = 'cron_secret' LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_cron_secret() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_cron_secret() TO postgres, service_role;

-- 3) Reschedule SIP crons using hardcoded anon key (same pattern as execute-limit-orders) and x-cron-secret header
DO $$
DECLARE
  anon_key text := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndmcWdlZGdmd3lmbnFwb3JibHd3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NzAxMjIsImV4cCI6MjA4OTU0NjEyMn0.763HUnZTSp9wR1tgnGXGVCsbmtqYF46mIQaHzQOeOtU';
  fn_url text := 'https://wfqgedgfwyfnqporblww.supabase.co/functions/v1/sip-cron';
BEGIN
  PERFORM cron.unschedule('sip-india-execution');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$ BEGIN PERFORM cron.unschedule('sip-us-execution'); EXCEPTION WHEN OTHERS THEN NULL; END $$;

SELECT cron.schedule(
  'sip-india-execution',
  '50 3 * * 1-5',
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

SELECT cron.schedule(
  'sip-us-execution',
  '0 15 * * 1-5',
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

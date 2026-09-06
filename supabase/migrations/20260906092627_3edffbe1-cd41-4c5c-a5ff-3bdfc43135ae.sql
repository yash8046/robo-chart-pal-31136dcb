DO $$
BEGIN
  PERFORM cron.unschedule('notify-crypto-movers-weekday');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

DO $$
BEGIN
  PERFORM cron.unschedule('notify-crypto-movers-weekend');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

SELECT cron.schedule(
  'notify-crypto-movers-daily',
  '30 3,7,11,15 * * *',
  $$ SELECT net.http_post(
    url := 'https://wfqgedgfwyfnqporblww.supabase.co/functions/v1/notify-crypto-movers',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'SUPABASE_ANON_KEY' LIMIT 1),
      'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'SUPABASE_ANON_KEY' LIMIT 1)
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  ); $$
);
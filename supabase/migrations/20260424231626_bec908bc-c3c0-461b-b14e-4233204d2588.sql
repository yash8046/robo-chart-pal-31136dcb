-- Enable scheduled jobs and HTTP networking support for backend maintenance
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA extensions;

-- Function to remove expired notification history
CREATE OR REPLACE FUNCTION public.delete_expired_notifications()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.notifications
  WHERE created_at < now() - interval '7 days';
$$;

-- Replace any previous job with the same name, then schedule daily cleanup
SELECT cron.unschedule('delete-expired-notifications')
WHERE EXISTS (
  SELECT 1 FROM cron.job WHERE jobname = 'delete-expired-notifications'
);

SELECT cron.schedule(
  'delete-expired-notifications',
  '15 0 * * *',
  $$SELECT public.delete_expired_notifications();$$
);

-- Run once immediately so old history is removed right away
SELECT public.delete_expired_notifications();
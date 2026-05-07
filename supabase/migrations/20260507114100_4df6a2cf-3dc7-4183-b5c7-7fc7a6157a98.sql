
-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

-- Function to delete old notifications
CREATE OR REPLACE FUNCTION public.cleanup_old_notifications()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.notifications
  WHERE created_at < now() - interval '7 days';
$$;

-- Schedule daily cleanup at midnight UTC
SELECT cron.schedule(
  'cleanup-old-notifications',
  '0 0 * * *',
  $$SELECT public.cleanup_old_notifications()$$
);


-- Revoke public execute on the cleanup function
REVOKE EXECUTE ON FUNCTION public.cleanup_old_notifications() FROM anon, authenticated;

-- Immediately clean up existing old notifications
DELETE FROM public.notifications WHERE created_at < now() - interval '7 days';

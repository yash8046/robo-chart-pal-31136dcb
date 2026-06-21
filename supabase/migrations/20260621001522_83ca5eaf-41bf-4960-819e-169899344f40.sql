ALTER PUBLICATION supabase_realtime ADD TABLE public.app_releases;
ALTER TABLE public.app_releases REPLICA IDENTITY FULL;
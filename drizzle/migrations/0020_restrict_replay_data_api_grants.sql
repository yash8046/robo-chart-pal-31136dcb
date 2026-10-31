REVOKE ALL ON TABLE public.replay_datasets FROM anon, authenticated;
GRANT ALL ON TABLE public.replay_datasets TO service_role;
REVOKE ALL ON TABLE public.replay_sessions FROM anon, authenticated;
GRANT SELECT ON TABLE public.replay_sessions TO authenticated;
GRANT ALL ON TABLE public.replay_sessions TO service_role;
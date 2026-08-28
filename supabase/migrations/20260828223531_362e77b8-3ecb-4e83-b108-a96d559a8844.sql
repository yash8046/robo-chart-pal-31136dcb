REVOKE ALL ON FUNCTION public.cleanup_ai_rate_limits() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_ai_rate_limits() TO service_role;
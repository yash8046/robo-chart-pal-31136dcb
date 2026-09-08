REVOKE EXECUTE ON FUNCTION public.effective_paid_plan(uuid) FROM anon, authenticated, public;
GRANT EXECUTE ON FUNCTION public.effective_paid_plan(uuid) TO service_role;
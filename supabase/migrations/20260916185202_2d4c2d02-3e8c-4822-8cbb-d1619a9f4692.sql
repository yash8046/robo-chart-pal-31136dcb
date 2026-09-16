-- Retention tidy-up for write-only diagnostic tables.
-- Nothing financial, payment, subscription, order or security related is included.
CREATE OR REPLACE FUNCTION public.cleanup_diagnostic_retention()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.profile_onboarding_audit WHERE created_at < now() - interval '30 days';
  DELETE FROM public.app_update_events      WHERE created_at < now() - interval '30 days';
  DELETE FROM public.analytics_events       WHERE occurred_at < now() - interval '60 days';
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_diagnostic_retention() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cleanup_diagnostic_retention() TO service_role;

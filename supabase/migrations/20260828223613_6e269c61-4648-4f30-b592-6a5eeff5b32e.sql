CREATE OR REPLACE FUNCTION public.cleanup_ai_rate_limits()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rate_limits int := 0;
  v_insights    int := 0;
  v_jobs        int := 0;
BEGIN
  DELETE FROM public.ai_rate_limits
   WHERE request_at < now() - interval '24 hours';
  GET DIAGNOSTICS v_rate_limits = ROW_COUNT;

  DELETE FROM public.ai_insights_cache
   WHERE expires_at IS NOT NULL AND expires_at <= now();
  GET DIAGNOSTICS v_insights = ROW_COUNT;

  DELETE FROM public.ai_analysis_jobs
   WHERE status = 'completed'
     AND expires_at IS NOT NULL
     AND expires_at <= now();
  GET DIAGNOSTICS v_jobs = ROW_COUNT;

  DELETE FROM public.ai_analysis_jobs
   WHERE status = 'completed'
     AND expires_at IS NULL
     AND completed_at IS NOT NULL
     AND completed_at < now() - interval '1 day';

  RETURN jsonb_build_object(
    'rate_limits_deleted', v_rate_limits,
    'insights_deleted',    v_insights,
    'jobs_deleted',        v_jobs,
    'ran_at',              now()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_ai_rate_limits() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_ai_rate_limits() TO service_role;
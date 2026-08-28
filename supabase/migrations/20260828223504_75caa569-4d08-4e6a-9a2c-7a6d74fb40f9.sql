DROP FUNCTION IF EXISTS public.cleanup_ai_rate_limits();

CREATE FUNCTION public.cleanup_ai_rate_limits()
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
  -- 1. Rate-limit buckets older than 24h (original behaviour).
  DELETE FROM public.ai_rate_limits
   WHERE created_at < now() - interval '24 hours';
  GET DIAGNOSTICS v_rate_limits = ROW_COUNT;

  -- 2. Expired AI insight cache rows (server time only).
  DELETE FROM public.ai_insights_cache
   WHERE expires_at IS NOT NULL AND expires_at <= now();
  GET DIAGNOSTICS v_insights = ROW_COUNT;

  -- 3. Completed AI analysis jobs whose dynamic expiry has passed.
  --    In-flight (queued/processing) jobs and still-valid results are kept.
  DELETE FROM public.ai_analysis_jobs
   WHERE status = 'completed'
     AND expires_at IS NOT NULL
     AND expires_at <= now();
  GET DIAGNOSTICS v_jobs = ROW_COUNT;

  -- 4. Legacy/broken completed rows with no expiry at all can never be
  --    validated as fresh; drop them once they are older than a day so a
  --    malformed record cannot cache forever.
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
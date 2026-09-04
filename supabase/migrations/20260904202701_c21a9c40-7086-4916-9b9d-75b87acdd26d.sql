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
  v_jobs_dead   int := 0;
  v_unlocks     int := 0;
BEGIN
  DELETE FROM public.ai_rate_limits
   WHERE request_at < now() - interval '24 hours';
  GET DIAGNOSTICS v_rate_limits = ROW_COUNT;

  DELETE FROM public.ai_insights_cache
   WHERE expires_at IS NOT NULL AND expires_at <= now();
  GET DIAGNOSTICS v_insights = ROW_COUNT;

  -- Unlock rows for analyses that already expired (FK cascade also covers job deletes below).
  DELETE FROM public.ai_analysis_unlocks u
   USING public.ai_analysis_jobs j
   WHERE u.job_id = j.id
     AND (
       (j.expires_at IS NOT NULL AND j.expires_at <= now())
       OR j.status <> 'completed'
       OR (j.expires_at IS NULL AND j.completed_at IS NOT NULL
           AND j.completed_at < now() - interval '1 day')
     );
  GET DIAGNOSTICS v_unlocks = ROW_COUNT;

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

  DELETE FROM public.ai_analysis_jobs
   WHERE status IN ('failed','expired')
     AND COALESCE(failed_at, completed_at, created_at) < now() - interval '1 day';
  GET DIAGNOSTICS v_jobs_dead = ROW_COUNT;

  RETURN jsonb_build_object(
    'rate_limits_deleted', v_rate_limits,
    'insights_deleted',    v_insights,
    'jobs_deleted',        v_jobs,
    'dead_jobs_deleted',   v_jobs_dead,
    'unlocks_deleted',     v_unlocks,
    'ran_at',              now()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_ai_rate_limits() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_ai_rate_limits() TO service_role;
CREATE OR REPLACE FUNCTION public.ai_analysis_start_job(_asset_key text, _asset_type text, _symbol text, _display_symbol text DEFAULT NULL::text, _timeframe text DEFAULT NULL::text, _force boolean DEFAULT false)
 RETURNS ai_analysis_jobs
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _row public.ai_analysis_jobs;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;

  PERFORM public.ai_analysis_reap_stale(_uid, _asset_key);

  SELECT * INTO _row FROM public.ai_analysis_jobs
   WHERE user_id = _uid AND asset_key = _asset_key AND status IN ('queued','processing')
   ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN RETURN _row; END IF;

  IF NOT _force THEN
    SELECT * INTO _row FROM public.ai_analysis_jobs
     WHERE user_id = _uid AND asset_key = _asset_key AND status = 'completed'
       AND expires_at IS NOT NULL AND expires_at > now()
     ORDER BY completed_at DESC LIMIT 1;
    IF FOUND THEN RETURN _row; END IF;
  END IF;

  INSERT INTO public.ai_analysis_jobs (user_id, asset_key, asset_type, symbol, display_symbol, timeframe, status, started_at)
  VALUES (_uid, _asset_key, _asset_type, _symbol, _display_symbol, _timeframe, 'processing', now())
  RETURNING * INTO _row;
  RETURN _row;
END; $function$;
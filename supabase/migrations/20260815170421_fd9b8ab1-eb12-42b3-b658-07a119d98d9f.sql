-- Reap stale in-progress AI analysis jobs and add a release RPC.
CREATE OR REPLACE FUNCTION public.ai_analysis_reap_stale(_uid uuid, _asset_key text)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.ai_analysis_jobs
     SET status = 'expired', failed_at = now(),
         error = COALESCE(error, 'Job abandoned (client closed)')
   WHERE user_id = _uid AND asset_key = _asset_key
     AND status IN ('queued','processing')
     AND COALESCE(started_at, created_at) < now() - interval '5 minutes';
$$;

CREATE OR REPLACE FUNCTION public.ai_analysis_start_job(
  _asset_key text,
  _asset_type text,
  _symbol text,
  _display_symbol text DEFAULT NULL,
  _timeframe text DEFAULT NULL
) RETURNS public.ai_analysis_jobs
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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

  SELECT * INTO _row FROM public.ai_analysis_jobs
   WHERE user_id = _uid AND asset_key = _asset_key AND status = 'completed'
     AND expires_at IS NOT NULL AND expires_at > now()
   ORDER BY completed_at DESC LIMIT 1;
  IF FOUND THEN RETURN _row; END IF;

  INSERT INTO public.ai_analysis_jobs (user_id, asset_key, asset_type, symbol, display_symbol, timeframe, status, started_at)
  VALUES (_uid, _asset_key, _asset_type, _symbol, _display_symbol, _timeframe, 'processing', now())
  RETURNING * INTO _row;
  RETURN _row;
END; $$;

-- Latest relevant job; reaps stale rows so the UI never wedges on "in progress".
CREATE OR REPLACE FUNCTION public.ai_analysis_latest(_asset_key text)
RETURNS public.ai_analysis_jobs
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  _row public.ai_analysis_jobs;
BEGIN
  IF _uid IS NULL THEN RETURN NULL; END IF;
  PERFORM public.ai_analysis_reap_stale(_uid, _asset_key);
  SELECT * INTO _row FROM public.ai_analysis_jobs
   WHERE user_id = _uid AND asset_key = _asset_key AND status IN ('queued','processing')
   ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN RETURN _row; END IF;
  SELECT * INTO _row FROM public.ai_analysis_jobs
   WHERE user_id = _uid AND asset_key = _asset_key AND status = 'completed'
   ORDER BY completed_at DESC LIMIT 1;
  RETURN _row;
END; $$;

-- Completion must always carry an authoritative expiry.
CREATE OR REPLACE FUNCTION public.ai_analysis_complete_job(
  _job_id uuid,
  _result jsonb,
  _expires_at timestamptz,
  _expiration_reason text,
  _market_state text DEFAULT NULL,
  _market_session text DEFAULT NULL,
  _volatility_snapshot jsonb DEFAULT NULL,
  _data_timestamp timestamptz DEFAULT NULL,
  _notify boolean DEFAULT true
) RETURNS public.ai_analysis_jobs
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  _row public.ai_analysis_jobs;
  _exp timestamptz := COALESCE(_expires_at, now() + interval '2 hours');
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  IF _exp <= now() THEN _exp := now() + interval '20 minutes'; END IF;

  UPDATE public.ai_analysis_jobs
     SET status = 'completed', result = _result, progress = 100,
         generated_at = now(), completed_at = now(),
         expires_at = _exp,
         expiration_reason = COALESCE(_expiration_reason, 'Standard validity window.'),
         market_state = _market_state, market_session = _market_session,
         volatility_snapshot = _volatility_snapshot,
         data_timestamp = COALESCE(_data_timestamp, now()), error = NULL
   WHERE id = _job_id AND user_id = _uid AND status <> 'completed'
   RETURNING * INTO _row;

  IF NOT FOUND THEN
    SELECT * INTO _row FROM public.ai_analysis_jobs WHERE id = _job_id AND user_id = _uid;
    RETURN _row;
  END IF;

  IF _notify AND _row.notified_at IS NULL THEN
    INSERT INTO public.notifications (user_id, category, title, body, data)
    VALUES (
      _uid, 'ai_analysis', 'AI Analysis Ready',
      'Your AI analysis for ' || COALESCE(_row.display_symbol, _row.symbol) || ' is now available.',
      jsonb_build_object(
        'url', CASE WHEN _row.asset_type = 'crypto'
                    THEN '/crypto/' || _row.symbol || '?tab=ai'
                    ELSE '/stock/' || _row.symbol || '?tab=ai' END,
        'job_id', _row.id, 'symbol', _row.symbol, 'asset_type', _row.asset_type,
        'dedupe_key', 'ai_job:' || _row.id
      )
    );
    UPDATE public.ai_analysis_jobs SET notified_at = now() WHERE id = _row.id RETURNING * INTO _row;
  END IF;

  RETURN _row;
END; $$;

-- Release a job that produced no persistable result (cache hit / no expiry).
CREATE OR REPLACE FUNCTION public.ai_analysis_release_job(_job_id uuid, _reason text DEFAULT NULL)
RETURNS public.ai_analysis_jobs
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  _row public.ai_analysis_jobs;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  UPDATE public.ai_analysis_jobs
     SET status = 'expired', completed_at = now(),
         error = COALESCE(_reason, 'Released without a stored result')
   WHERE id = _job_id AND user_id = _uid AND status IN ('queued','processing')
   RETURNING * INTO _row;
  RETURN _row;
END; $$;

GRANT EXECUTE ON FUNCTION public.ai_analysis_release_job(uuid,text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.ai_analysis_reap_stale(uuid,text) FROM anon, authenticated;

-- One-off cleanup of rows already wedged in progress.
UPDATE public.ai_analysis_jobs
   SET status = 'expired', failed_at = now(), error = COALESCE(error,'Job abandoned (client closed)')
 WHERE status IN ('queued','processing')
   AND COALESCE(started_at, created_at) < now() - interval '5 minutes';
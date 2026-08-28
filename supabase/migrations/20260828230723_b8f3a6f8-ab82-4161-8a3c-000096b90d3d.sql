
-- Shared (global) AI analysis cache: keyed by asset_key only, never by user.

CREATE INDEX IF NOT EXISTS ai_analysis_jobs_asset_key_status_idx
  ON public.ai_analysis_jobs (asset_key, status, completed_at DESC);

-- Reap stale globally for the asset
CREATE OR REPLACE FUNCTION public.ai_analysis_reap_stale(_uid uuid, _asset_key text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.ai_analysis_jobs
     SET status = 'expired', failed_at = now(),
         error = COALESCE(error, 'Job abandoned (client closed)')
   WHERE asset_key = _asset_key
     AND status IN ('queued','processing')
     AND COALESCE(started_at, created_at) < now() - interval '5 minutes';
$$;

CREATE OR REPLACE FUNCTION public.ai_analysis_start_job(
  _asset_key text, _asset_type text, _symbol text,
  _display_symbol text DEFAULT NULL, _timeframe text DEFAULT NULL, _force boolean DEFAULT false)
RETURNS public.ai_analysis_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _row public.ai_analysis_jobs;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;

  PERFORM public.ai_analysis_reap_stale(_uid, _asset_key);

  -- Shared cache first: any user's still-valid completed analysis for this asset.
  IF NOT _force THEN
    SELECT * INTO _row FROM public.ai_analysis_jobs
     WHERE asset_key = _asset_key AND status = 'completed'
       AND result IS NOT NULL
       AND expires_at IS NOT NULL AND expires_at > now()
     ORDER BY completed_at DESC LIMIT 1;
    IF FOUND THEN RETURN _row; END IF;
  END IF;

  -- A generation already in flight for this asset (any user) — join it.
  SELECT * INTO _row FROM public.ai_analysis_jobs
   WHERE asset_key = _asset_key AND status IN ('queued','processing')
   ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN RETURN _row; END IF;

  INSERT INTO public.ai_analysis_jobs (user_id, asset_key, asset_type, symbol, display_symbol, timeframe, status, started_at)
  VALUES (_uid, _asset_key, _asset_type, _symbol, _display_symbol, _timeframe, 'processing', now())
  RETURNING * INTO _row;
  RETURN _row;
END; $$;

CREATE OR REPLACE FUNCTION public.ai_analysis_latest(_asset_key text)
RETURNS public.ai_analysis_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _row public.ai_analysis_jobs;
BEGIN
  IF _uid IS NULL THEN RETURN NULL; END IF;
  PERFORM public.ai_analysis_reap_stale(_uid, _asset_key);

  SELECT * INTO _row FROM public.ai_analysis_jobs
   WHERE asset_key = _asset_key AND status = 'completed'
     AND result IS NOT NULL
     AND expires_at IS NOT NULL AND expires_at > now()
   ORDER BY completed_at DESC LIMIT 1;
  IF FOUND THEN RETURN _row; END IF;

  SELECT * INTO _row FROM public.ai_analysis_jobs
   WHERE asset_key = _asset_key AND status IN ('queued','processing')
   ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN RETURN _row; END IF;

  SELECT * INTO _row FROM public.ai_analysis_jobs
   WHERE asset_key = _asset_key AND status = 'completed'
   ORDER BY completed_at DESC LIMIT 1;
  RETURN _row;
END; $$;

-- Any authenticated caller may finish a shared job; the notification still
-- goes to the user who started it.
CREATE OR REPLACE FUNCTION public.ai_analysis_complete_job(
  _job_id uuid, _result jsonb, _expires_at timestamptz DEFAULT NULL, _expiration_reason text DEFAULT NULL,
  _market_state text DEFAULT NULL, _market_session text DEFAULT NULL, _volatility_snapshot jsonb DEFAULT NULL,
  _data_timestamp timestamptz DEFAULT NULL, _notify boolean DEFAULT true)
RETURNS public.ai_analysis_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
   WHERE id = _job_id AND status <> 'completed'
   RETURNING * INTO _row;

  IF NOT FOUND THEN
    SELECT * INTO _row FROM public.ai_analysis_jobs WHERE id = _job_id;
    RETURN _row;
  END IF;

  IF _notify AND _row.notified_at IS NULL THEN
    INSERT INTO public.notifications (user_id, category, title, body, data)
    VALUES (
      _row.user_id, 'ai_analysis', 'AI Analysis Ready',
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

CREATE OR REPLACE FUNCTION public.ai_analysis_release_job(_job_id uuid, _reason text DEFAULT NULL)
RETURNS public.ai_analysis_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _row public.ai_analysis_jobs;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  UPDATE public.ai_analysis_jobs
     SET status = 'expired', completed_at = now(),
         error = COALESCE(_reason, 'Released without a stored result')
   WHERE id = _job_id AND status IN ('queued','processing')
   RETURNING * INTO _row;
  RETURN _row;
END; $$;

CREATE OR REPLACE FUNCTION public.ai_analysis_fail_job(_job_id uuid, _error text)
RETURNS public.ai_analysis_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _row public.ai_analysis_jobs;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  UPDATE public.ai_analysis_jobs
     SET status = 'failed', failed_at = now(), error = left(COALESCE(_error,'Unknown error'), 500)
   WHERE id = _job_id
   RETURNING * INTO _row;
  RETURN _row;
END; $$;

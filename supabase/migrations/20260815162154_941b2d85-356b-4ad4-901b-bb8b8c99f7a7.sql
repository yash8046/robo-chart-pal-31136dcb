CREATE TABLE IF NOT EXISTS public.ai_analysis_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  asset_key text NOT NULL,
  asset_type text NOT NULL,
  symbol text NOT NULL,
  display_symbol text,
  timeframe text,
  status text NOT NULL DEFAULT 'queued',
  progress int NOT NULL DEFAULT 0,
  result jsonb,
  error text,
  generated_at timestamptz,
  expires_at timestamptz,
  expiration_reason text,
  market_state text,
  market_session text,
  volatility_snapshot jsonb,
  data_timestamp timestamptz,
  notified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  completed_at timestamptz,
  failed_at timestamptz
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_analysis_jobs TO authenticated;
GRANT ALL ON public.ai_analysis_jobs TO service_role;

ALTER TABLE public.ai_analysis_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own ai analysis jobs" ON public.ai_analysis_jobs;
CREATE POLICY "Users manage own ai analysis jobs"
  ON public.ai_analysis_jobs FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE UNIQUE INDEX IF NOT EXISTS ai_analysis_jobs_active_uniq
  ON public.ai_analysis_jobs (user_id, asset_key)
  WHERE status IN ('queued','processing');

CREATE INDEX IF NOT EXISTS ai_analysis_jobs_lookup
  ON public.ai_analysis_jobs (user_id, asset_key, created_at DESC);

-- Start (or re-attach to) a job. Returns the row that the client should render.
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

  -- Existing active job wins (no duplicates).
  SELECT * INTO _row FROM public.ai_analysis_jobs
   WHERE user_id = _uid AND asset_key = _asset_key AND status IN ('queued','processing')
   ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN RETURN _row; END IF;

  -- Valid, unexpired completed analysis wins next.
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
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;

  UPDATE public.ai_analysis_jobs
     SET status = 'completed', result = _result, progress = 100,
         generated_at = now(), completed_at = now(),
         expires_at = _expires_at, expiration_reason = _expiration_reason,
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

CREATE OR REPLACE FUNCTION public.ai_analysis_fail_job(_job_id uuid, _error text)
RETURNS public.ai_analysis_jobs
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  _row public.ai_analysis_jobs;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  UPDATE public.ai_analysis_jobs
     SET status = 'failed', failed_at = now(), error = left(COALESCE(_error,'Unknown error'), 500)
   WHERE id = _job_id AND user_id = _uid
   RETURNING * INTO _row;
  RETURN _row;
END; $$;

-- Latest relevant job (active or most recent completed) for an asset.
CREATE OR REPLACE FUNCTION public.ai_analysis_latest(_asset_key text)
RETURNS public.ai_analysis_jobs
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  _row public.ai_analysis_jobs;
BEGIN
  IF _uid IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO _row FROM public.ai_analysis_jobs
   WHERE user_id = _uid AND asset_key = _asset_key AND status IN ('queued','processing')
   ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN RETURN _row; END IF;
  SELECT * INTO _row FROM public.ai_analysis_jobs
   WHERE user_id = _uid AND asset_key = _asset_key AND status = 'completed'
   ORDER BY completed_at DESC LIMIT 1;
  RETURN _row;
END; $$;

GRANT EXECUTE ON FUNCTION public.ai_analysis_start_job(text,text,text,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_analysis_complete_job(uuid,jsonb,timestamptz,text,text,text,jsonb,timestamptz,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_analysis_fail_job(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_analysis_latest(text) TO authenticated;
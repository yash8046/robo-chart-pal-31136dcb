-- Per-user entitlement for shared AI analyses.
CREATE TABLE IF NOT EXISTS public.ai_analysis_unlocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  job_id uuid NOT NULL REFERENCES public.ai_analysis_jobs(id) ON DELETE CASCADE,
  asset_key text NOT NULL,
  credits_charged integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, job_id)
);

GRANT SELECT ON public.ai_analysis_unlocks TO authenticated;
GRANT ALL ON public.ai_analysis_unlocks TO service_role;
ALTER TABLE public.ai_analysis_unlocks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own unlocks" ON public.ai_analysis_unlocks;
CREATE POLICY "own unlocks" ON public.ai_analysis_unlocks
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS ai_analysis_unlocks_user_asset_idx
  ON public.ai_analysis_unlocks (user_id, asset_key);

CREATE OR REPLACE FUNCTION public.ai_analysis_entitle(_uid uuid, _job public.ai_analysis_jobs, _cost integer DEFAULT 2)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _bal public.user_credit_balances%ROWTYPE;
  _total integer;
  _rem integer;
  _d integer; _m integer; _b integer; _t integer;
  _idem text;
BEGIN
  IF _job.id IS NULL THEN RETURN false; END IF;
  IF _job.user_id = _uid THEN RETURN true; END IF;
  IF EXISTS (SELECT 1 FROM public.ai_analysis_unlocks WHERE user_id = _uid AND job_id = _job.id) THEN
    RETURN true;
  END IF;

  PERFORM public.ensure_credit_balance(_uid);
  PERFORM pg_advisory_xact_lock(hashtext(_uid::text || ':aiunlock'));

  SELECT * INTO _bal FROM public.user_credit_balances WHERE user_id = _uid FOR UPDATE;
  _total := COALESCE(_bal.daily_credits,0) + COALESCE(_bal.monthly_credits,0)
          + COALESCE(_bal.bonus_credits,0) + COALESCE(_bal.topup_credits,0);
  IF _total < _cost THEN RETURN false; END IF;

  _rem := _cost;
  _d := LEAST(_bal.daily_credits, _rem);   _rem := _rem - _d;
  _m := LEAST(_bal.monthly_credits, _rem); _rem := _rem - _m;
  _b := LEAST(_bal.bonus_credits, _rem);   _rem := _rem - _b;
  _t := LEAST(_bal.topup_credits, _rem);

  UPDATE public.user_credit_balances
     SET daily_credits = daily_credits - _d,
         monthly_credits = monthly_credits - _m,
         bonus_credits = bonus_credits - _b,
         topup_credits = topup_credits - _t,
         updated_at = now()
   WHERE user_id = _uid;

  _idem := 'ai:shared-unlock:' || _uid::text || ':' || _job.id::text;
  BEGIN
    INSERT INTO public.credit_ledger(user_id, delta, bucket, kind, source, reference_id,
                                     idempotency_key, metadata, balance_after)
    VALUES (_uid, -_cost, 'mixed', 'consume', 'ai:ai-analysis:shared-cache', _job.id::text,
            _idem, jsonb_build_object('asset_key', _job.asset_key, 'symbol', _job.symbol,
                                      'shared_job', true), _total - _cost);
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  INSERT INTO public.ai_analysis_unlocks(user_id, job_id, asset_key, credits_charged)
  VALUES (_uid, _job.id, _job.asset_key, _cost)
  ON CONFLICT (user_id, job_id) DO NOTHING;

  RETURN true;
END; $$;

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

  IF NOT _force THEN
    SELECT * INTO _row FROM public.ai_analysis_jobs
     WHERE asset_key = _asset_key AND status = 'completed'
       AND result IS NOT NULL
       AND expires_at IS NOT NULL AND expires_at > now()
     ORDER BY completed_at DESC LIMIT 1;
    IF FOUND THEN
      IF public.ai_analysis_entitle(_uid, _row, 2) THEN
        RETURN _row;
      END IF;
      _row.result := NULL;
      _row.status := 'expired';
      _row.error := 'LOCKED';
      RETURN _row;
    END IF;
  END IF;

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

  SELECT * INTO _row FROM public.ai_analysis_jobs j
   WHERE j.asset_key = _asset_key AND j.status = 'completed'
     AND j.result IS NOT NULL
     AND j.expires_at IS NOT NULL AND j.expires_at > now()
     AND (j.user_id = _uid
          OR EXISTS (SELECT 1 FROM public.ai_analysis_unlocks u
                      WHERE u.user_id = _uid AND u.job_id = j.id))
   ORDER BY j.completed_at DESC LIMIT 1;
  IF FOUND THEN RETURN _row; END IF;

  SELECT * INTO _row FROM public.ai_analysis_jobs
   WHERE asset_key = _asset_key AND status IN ('queued','processing') AND user_id = _uid
   ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN RETURN _row; END IF;

  SELECT * INTO _row FROM public.ai_analysis_jobs j
   WHERE j.asset_key = _asset_key AND j.status = 'completed'
     AND (j.user_id = _uid
          OR EXISTS (SELECT 1 FROM public.ai_analysis_unlocks u
                      WHERE u.user_id = _uid AND u.job_id = j.id))
   ORDER BY j.completed_at DESC LIMIT 1;
  RETURN _row;
END; $$;

REVOKE ALL ON FUNCTION public.ai_analysis_entitle(uuid, public.ai_analysis_jobs, integer) FROM public;
REVOKE ALL ON FUNCTION public.ai_analysis_entitle(uuid, public.ai_analysis_jobs, integer) FROM anon;
REVOKE ALL ON FUNCTION public.ai_analysis_entitle(uuid, public.ai_analysis_jobs, integer) FROM authenticated;
CREATE TABLE public.fno_instruments (
 source text NOT NULL, symbol text NOT NULL, name text NOT NULL, category text NOT NULL,
 enabled boolean NOT NULL DEFAULT false, discovered_at timestamptz NOT NULL, metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
 PRIMARY KEY(source,symbol)
);
GRANT ALL ON public.fno_instruments TO service_role;
ALTER TABLE public.fno_instruments ENABLE ROW LEVEL SECURITY;
CREATE POLICY fno_instruments_service ON public.fno_instruments FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE TABLE public.fno_ingestion_state (
 cache_key text PRIMARY KEY, owner uuid, lease_until timestamptz, next_attempt_at timestamptz NOT NULL DEFAULT now(),
 restricted boolean NOT NULL DEFAULT false, last_error text, last_success_at timestamptz,
 attempts bigint NOT NULL DEFAULT 0, failures bigint NOT NULL DEFAULT 0, upstream_requests bigint NOT NULL DEFAULT 0,
 writes bigint NOT NULL DEFAULT 0, last_duration_ms integer, updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.fno_ingestion_state TO service_role;
ALTER TABLE public.fno_ingestion_state ENABLE ROW LEVEL SECURITY;
CREATE POLICY fno_state_service ON public.fno_ingestion_state FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE TABLE public.fno_latest_snapshots (
 cache_key text PRIMARY KEY, source text NOT NULL, symbol text NOT NULL, kind text NOT NULL CHECK(kind IN ('options','futures')),
 fingerprint text NOT NULL, exchange_at timestamptz NOT NULL, ingested_at timestamptz NOT NULL,
 release_at timestamptz NOT NULL, permission_evidence text NOT NULL, payload jsonb NOT NULL
);
GRANT ALL ON public.fno_latest_snapshots TO service_role;
ALTER TABLE public.fno_latest_snapshots ENABLE ROW LEVEL SECURITY;
CREATE POLICY fno_latest_service ON public.fno_latest_snapshots FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE TABLE public.fno_snapshot_history (
 cache_key text NOT NULL, fingerprint text NOT NULL, exchange_at timestamptz NOT NULL, ingested_at timestamptz NOT NULL,
 release_at timestamptz NOT NULL, expires_at timestamptz NOT NULL, permission_evidence text NOT NULL, payload jsonb NOT NULL,
 PRIMARY KEY(cache_key,fingerprint)
);
GRANT ALL ON public.fno_snapshot_history TO service_role;
ALTER TABLE public.fno_snapshot_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY fno_history_service ON public.fno_snapshot_history FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE INDEX fno_history_release ON public.fno_snapshot_history(cache_key,release_at DESC);
CREATE INDEX fno_history_retention ON public.fno_snapshot_history(expires_at);
CREATE OR REPLACE FUNCTION public.fno_claim_ingestion(p_key text,p_owner uuid,p_lease_seconds integer DEFAULT 45)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 INSERT INTO public.fno_ingestion_state(cache_key,owner,lease_until,attempts)
 VALUES(p_key,p_owner,now()+make_interval(secs=>least(greatest(p_lease_seconds,15),120)),1)
 ON CONFLICT(cache_key) DO UPDATE SET owner=p_owner,lease_until=now()+make_interval(secs=>least(greatest(p_lease_seconds,15),120)),attempts=fno_ingestion_state.attempts+1,updated_at=now()
 WHERE NOT fno_ingestion_state.restricted AND fno_ingestion_state.next_attempt_at<=now() AND (fno_ingestion_state.lease_until IS NULL OR fno_ingestion_state.lease_until<=now());
 RETURN FOUND;
END; $$;
REVOKE ALL ON FUNCTION public.fno_claim_ingestion(text,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fno_claim_ingestion(text,uuid,integer) TO service_role;
CREATE OR REPLACE FUNCTION public.fno_finish_ingestion(p_key text,p_owner uuid,p_snapshot jsonb,p_fingerprint text,p_evidence text,p_release_at timestamptz,p_retention_seconds integer,p_interval_seconds integer,p_requests integer,p_duration integer,p_error text DEFAULT NULL,p_restricted boolean DEFAULT false)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_state public.fno_ingestion_state; v_changed boolean:=false;
BEGIN
 SELECT * INTO v_state FROM public.fno_ingestion_state WHERE cache_key=p_key FOR UPDATE;
 IF NOT FOUND OR v_state.owner IS DISTINCT FROM p_owner OR v_state.lease_until<=now() THEN RETURN false; END IF;
 IF p_snapshot IS NOT NULL THEN
  IF coalesce(p_evidence,'')='' THEN RAISE EXCEPTION 'Permission evidence required'; END IF;
  INSERT INTO public.fno_latest_snapshots(cache_key,source,symbol,kind,fingerprint,exchange_at,ingested_at,release_at,permission_evidence,payload)
  VALUES(p_key,p_snapshot->>'source',p_snapshot->'underlying'->>'symbol',p_snapshot->>'kind',p_fingerprint,(p_snapshot->>'exchangeAt')::timestamptz,(p_snapshot->>'ingestedAt')::timestamptz,p_release_at,p_evidence,p_snapshot)
  ON CONFLICT(cache_key) DO UPDATE SET fingerprint=excluded.fingerprint,exchange_at=excluded.exchange_at,ingested_at=excluded.ingested_at,release_at=excluded.release_at,permission_evidence=excluded.permission_evidence,payload=excluded.payload
  WHERE fno_latest_snapshots.fingerprint<>excluded.fingerprint AND fno_latest_snapshots.exchange_at<=excluded.exchange_at;
  v_changed:=FOUND;
  IF v_changed AND p_retention_seconds>0 THEN
   INSERT INTO public.fno_snapshot_history(cache_key,fingerprint,exchange_at,ingested_at,release_at,expires_at,permission_evidence,payload)
   VALUES(p_key,p_fingerprint,(p_snapshot->>'exchangeAt')::timestamptz,(p_snapshot->>'ingestedAt')::timestamptz,p_release_at,now()+make_interval(secs=>least(p_retention_seconds,604800)),p_evidence,p_snapshot)
   ON CONFLICT DO NOTHING;
  END IF;
  DELETE FROM public.fno_snapshot_history WHERE cache_key=p_key AND expires_at<=now();
 END IF;
 UPDATE public.fno_ingestion_state SET owner=NULL,lease_until=NULL,next_attempt_at=now()+make_interval(secs=>greatest(p_interval_seconds,30)),restricted=p_restricted,last_error=p_error,
 last_success_at=CASE WHEN p_snapshot IS NOT NULL THEN now() ELSE last_success_at END,failures=failures+CASE WHEN p_error IS NULL THEN 0 ELSE 1 END,
 upstream_requests=upstream_requests+greatest(p_requests,0),writes=writes+CASE WHEN v_changed THEN 1 ELSE 0 END,last_duration_ms=p_duration,updated_at=now() WHERE cache_key=p_key;
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.fno_finish_ingestion(text,uuid,jsonb,text,text,timestamptz,integer,integer,integer,integer,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fno_finish_ingestion(text,uuid,jsonb,text,text,timestamptz,integer,integer,integer,integer,text,boolean) TO service_role;
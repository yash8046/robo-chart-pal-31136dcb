REVOKE ALL ON public.fno_instruments,public.fno_ingestion_state,public.fno_latest_snapshots,public.fno_snapshot_history FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.fno_instruments,public.fno_ingestion_state,public.fno_latest_snapshots,public.fno_snapshot_history TO service_role;
CREATE OR REPLACE FUNCTION public.fno_replace_discovery(p_source text,p_instruments jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_count integer;
BEGIN
 IF p_source='unconfigured' OR jsonb_typeof(p_instruments)<>'array' OR jsonb_array_length(p_instruments)>500 THEN RAISE EXCEPTION 'Invalid discovery'; END IF;
 IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_instruments) r WHERE coalesce(r->>'symbol','') !~ '^[A-Z][A-Z0-9&-]{0,19}$' OR coalesce(r->>'category','') NOT IN ('index','equity') OR coalesce(r->>'name','')='') THEN RAISE EXCEPTION 'Invalid instrument'; END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(p_instruments))<>(SELECT count(DISTINCT r->>'symbol') FROM jsonb_array_elements(p_instruments) r) THEN RAISE EXCEPTION 'Duplicate symbol'; END IF;
 UPDATE public.fno_instruments SET enabled=false WHERE source=p_source;
 INSERT INTO public.fno_instruments(source,symbol,name,category,enabled,discovered_at,metadata)
 SELECT p_source,r->>'symbol',r->>'name',r->>'category',coalesce((r->>'enabled')::boolean,false),now(),coalesce(r->'metadata','{}'::jsonb) FROM jsonb_array_elements(p_instruments) r
 ON CONFLICT(source,symbol) DO UPDATE SET name=excluded.name,category=excluded.category,enabled=excluded.enabled,discovered_at=excluded.discovered_at,metadata=excluded.metadata;
 GET DIAGNOSTICS v_count=ROW_COUNT;
 RETURN v_count;
END; $$;
REVOKE ALL ON FUNCTION public.fno_replace_discovery(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fno_replace_discovery(text,jsonb) TO service_role;
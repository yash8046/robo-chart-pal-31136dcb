CREATE POLICY journal_screenshot_read ON storage.objects FOR SELECT TO authenticated USING(bucket_id='journal-screenshots' AND (storage.foldername(name))[1]=auth.uid()::text);
CREATE POLICY journal_screenshot_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='journal-screenshots' AND (storage.foldername(name))[1]=auth.uid()::text AND lower(storage.extension(name)) IN ('png','jpg','jpeg','webp'));
CREATE POLICY journal_screenshot_delete ON storage.objects FOR DELETE TO authenticated USING(bucket_id='journal-screenshots' AND (storage.foldername(name))[1]=auth.uid()::text);
CREATE TABLE public.custom_margin_settings(user_id uuid PRIMARY KEY, stock_leverage numeric NOT NULL DEFAULT 1 CHECK(stock_leverage BETWEEN 1 AND 10), stock_interest_pct numeric NOT NULL DEFAULT 0 CHECK(stock_interest_pct BETWEEN 0 AND 36), pledge_charge numeric NOT NULL DEFAULT 0 CHECK(pledge_charge BETWEEN 0 AND 1000), unpledge_charge numeric NOT NULL DEFAULT 0 CHECK(unpledge_charge BETWEEN 0 AND 1000), fno_margin_pct numeric CHECK(fno_margin_pct BETWEEN 0.05 AND 1), crypto_leverage numeric NOT NULL DEFAULT 1 CHECK(crypto_leverage BETWEEN 1 AND 10), updated_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.custom_margin_settings TO authenticated;
GRANT ALL ON public.custom_margin_settings TO service_role;
ALTER TABLE public.custom_margin_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_custom_margin ON public.custom_margin_settings FOR SELECT TO authenticated USING(user_id=auth.uid());
CREATE TABLE public.custom_margin_audit(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL,actor_id uuid,old_settings jsonb,new_settings jsonb,created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.custom_margin_audit TO authenticated;
GRANT ALL ON public.custom_margin_audit TO service_role;
ALTER TABLE public.custom_margin_audit ENABLE ROW LEVEL SECURITY;
CREATE POLICY admin_margin_audit ON public.custom_margin_audit FOR SELECT TO authenticated USING(public.has_permission(auth.uid(),'users.read'));
CREATE FUNCTION public.tools_margin_enabled() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT COALESCE((SELECT enabled FROM public.feature_flags WHERE key='custom_margin_enabled'),false) $$;
CREATE FUNCTION public.tools_effective_margin(_user_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s public.custom_margin_settings%ROWTYPE;
BEGIN
 IF NOT public.tools_margin_enabled() OR COALESCE(public.current_plan_id(_user_id),'free') NOT IN ('pro','elite') THEN RETURN jsonb_build_object('stock_leverage',1,'crypto_leverage',1,'stock_interest_pct',0,'pledge_charge',0,'unpledge_charge',0,'fno_margin_pct',NULL); END IF;
 SELECT * INTO s FROM public.custom_margin_settings WHERE user_id=_user_id;
 RETURN jsonb_build_object('stock_leverage',LEAST(10,GREATEST(1,COALESCE(s.stock_leverage,1))),'crypto_leverage',LEAST(10,GREATEST(1,COALESCE(s.crypto_leverage,1))),'stock_interest_pct',LEAST(36,GREATEST(0,COALESCE(s.stock_interest_pct,0))),'pledge_charge',LEAST(1000,GREATEST(0,COALESCE(s.pledge_charge,0))),'unpledge_charge',LEAST(1000,GREATEST(0,COALESCE(s.unpledge_charge,0))),'fno_margin_pct',s.fno_margin_pct);
END $$;
CREATE FUNCTION public.save_custom_margin(_settings jsonb DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE u uuid:=auth.uid(); old_s jsonb; new_s jsonb;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF NOT public.tools_margin_enabled() THEN RAISE EXCEPTION 'Custom margin is disabled'; END IF;
 IF COALESCE(public.current_plan_id(u),'free') NOT IN ('pro','elite') THEN RAISE EXCEPTION 'Pro plan required'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(u::text,1));
 SELECT to_jsonb(s) INTO old_s FROM public.custom_margin_settings s WHERE user_id=u;
 INSERT INTO public.custom_margin_settings(user_id,stock_leverage,crypto_leverage,stock_interest_pct,pledge_charge,unpledge_charge,fno_margin_pct)
 VALUES(u,LEAST(10,GREATEST(1,COALESCE((_settings->>'stock_leverage')::numeric,1))),LEAST(10,GREATEST(1,COALESCE((_settings->>'crypto_leverage')::numeric,1))),LEAST(36,GREATEST(0,COALESCE((_settings->>'stock_interest_pct')::numeric,0))),LEAST(1000,GREATEST(0,COALESCE((_settings->>'pledge_charge')::numeric,0))),LEAST(1000,GREATEST(0,COALESCE((_settings->>'unpledge_charge')::numeric,0))),CASE WHEN _settings->>'fno_margin_pct' IS NULL THEN NULL ELSE LEAST(1,GREATEST(0.05,(_settings->>'fno_margin_pct')::numeric)) END)
 ON CONFLICT(user_id) DO UPDATE SET stock_leverage=EXCLUDED.stock_leverage,crypto_leverage=EXCLUDED.crypto_leverage,stock_interest_pct=EXCLUDED.stock_interest_pct,pledge_charge=EXCLUDED.pledge_charge,unpledge_charge=EXCLUDED.unpledge_charge,fno_margin_pct=EXCLUDED.fno_margin_pct,updated_at=now();
 SELECT to_jsonb(s) INTO new_s FROM public.custom_margin_settings s WHERE user_id=u;
 INSERT INTO public.custom_margin_audit(user_id,actor_id,old_settings,new_settings) VALUES(u,u,old_s,new_s);
 RETURN new_s;
END $$;
REVOKE ALL ON FUNCTION public.tools_margin_enabled(),public.tools_effective_margin(uuid),public.save_custom_margin(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tools_margin_enabled(),public.tools_effective_margin(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.save_custom_margin(jsonb) TO authenticated;
ALTER TABLE public.paper_positions ADD COLUMN margin_settings jsonb NOT NULL DEFAULT '{}', ADD COLUMN borrowed_notional numeric NOT NULL DEFAULT 0, ADD COLUMN collateral numeric NOT NULL DEFAULT 0;
ALTER TABLE public.limit_orders ADD COLUMN margin_settings jsonb NOT NULL DEFAULT '{}';
ALTER TABLE public.crypto_limit_orders ADD COLUMN margin_settings jsonb NOT NULL DEFAULT '{}';
CREATE TABLE public.market_breadth_snapshots(market text NOT NULL CHECK(market IN ('stocks','fno','crypto')),bucket_at timestamptz NOT NULL,session_date date NOT NULL,advancers integer NOT NULL,decliners integer NOT NULL,unchanged integer NOT NULL,expected integer NOT NULL,missing integer NOT NULL,source_at timestamptz,source_to timestamptz,ingested_at timestamptz NOT NULL DEFAULT now(),net integer NOT NULL,cumulative_ad bigint NOT NULL DEFAULT 0,details jsonb NOT NULL DEFAULT '{}',PRIMARY KEY(market,bucket_at));
GRANT SELECT ON public.market_breadth_snapshots TO authenticated;
GRANT ALL ON public.market_breadth_snapshots TO service_role;
ALTER TABLE public.market_breadth_snapshots ENABLE ROW LEVEL SECURITY;
CREATE POLICY authenticated_breadth ON public.market_breadth_snapshots FOR SELECT TO authenticated USING(true);
CREATE TABLE public.market_breadth_leases(market text PRIMARY KEY,owner uuid,lease_until timestamptz NOT NULL DEFAULT now(),last_attempt_at timestamptz);
GRANT ALL ON public.market_breadth_leases TO service_role;
ALTER TABLE public.market_breadth_leases ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.tools_claim_breadth(_market text,_owner uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 INSERT INTO public.market_breadth_leases(market,owner,lease_until,last_attempt_at) VALUES(_market,_owner,now()+interval '90 seconds',now()) ON CONFLICT(market) DO UPDATE SET owner=_owner,lease_until=now()+interval '90 seconds',last_attempt_at=now() WHERE public.market_breadth_leases.lease_until<now();
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.tools_claim_breadth(text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tools_claim_breadth(text,uuid) TO service_role;
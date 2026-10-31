-- lovable-cron-fallback-reviewed: Live premium crossings require minute checks; wake on active orders, unschedule after orders and bounded notification retries drain; dispatch only session minutes, no holiday HTTP calls.
CREATE TABLE public.fno_order_worker_config (id boolean PRIMARY KEY DEFAULT true CHECK (id), callback_url text, lease_token uuid, lease_until timestamptz);
GRANT ALL ON public.fno_order_worker_config TO service_role;
ALTER TABLE public.fno_order_worker_config ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.fno_order_events (event_key text PRIMARY KEY, user_id uuid NOT NULL, event jsonb NOT NULL, status text NOT NULL DEFAULT 'pending', attempts integer NOT NULL DEFAULT 0, claim_token uuid, claimed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz, last_error text);
GRANT ALL ON public.fno_order_events TO service_role;
ALTER TABLE public.fno_order_events ENABLE ROW LEVEL SECURITY;
CREATE INDEX fno_order_events_pending ON public.fno_order_events(created_at) WHERE status IN ('pending','sending');
CREATE INDEX IF NOT EXISTS fno_orders_worker_active ON public.fno_orders(user_id) WHERE status IN ('pending','open');
CREATE OR REPLACE FUNCTION public.fno_sync_order_schedule() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE needed boolean; jid bigint;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('fno_order_schedule'));
 SELECT EXISTS(SELECT 1 FROM public.fno_orders WHERE status IN ('pending','open')) OR EXISTS(SELECT 1 FROM public.fno_order_events WHERE status IN ('pending','sending') AND attempts < 3) INTO needed;
 SELECT jobid INTO jid FROM cron.job WHERE jobname='fno-check-orders';
 IF needed AND jid IS NULL AND EXISTS(SELECT 1 FROM public.fno_order_worker_config WHERE callback_url IS NOT NULL) THEN
   PERFORM cron.schedule('fno-check-orders','* 4-10 * * 1-5','SELECT public.fno_dispatch_order_tick();');
 ELSIF NOT needed AND jid IS NOT NULL THEN PERFORM cron.unschedule(jid);
 END IF;
END; $$;
CREATE OR REPLACE FUNCTION public.fno_order_schedule_changed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN PERFORM public.fno_sync_order_schedule(); RETURN NULL; END; $$;
CREATE TRIGGER fno_order_worker_wakeup AFTER INSERT OR UPDATE OF status ON public.fno_orders FOR EACH STATEMENT EXECUTE FUNCTION public.fno_order_schedule_changed();
CREATE OR REPLACE FUNCTION public.fno_dispatch_order_tick() RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE local_time timestamp:=now() AT TIME ZONE 'Asia/Kolkata'; endpoint text; request_id bigint;
BEGIN
 PERFORM public.fno_sync_order_schedule();
 IF extract(isodow FROM local_time)>5 OR local_time::time < time '09:15' OR local_time::time > time '15:30' THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.trading_holidays WHERE holiday_date=local_time::date AND exchange IN ('NSE','BSE') AND is_full_day) THEN RETURN NULL; END IF;
 SELECT callback_url INTO endpoint FROM public.fno_order_worker_config WHERE id=true;
 IF endpoint IS NULL THEN RETURN NULL; END IF;
 SELECT net.http_post(url:=endpoint,headers:=jsonb_build_object('Content-Type','application/json','x-cron-secret',public.get_cron_secret()),body:='{}'::jsonb,timeout_milliseconds:=50000) INTO request_id;
 RETURN request_id;
END; $$;
CREATE OR REPLACE FUNCTION public.fno_claim_order_tick(_token uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 UPDATE public.fno_order_worker_config SET lease_token=_token,lease_until=now()+interval '55 seconds' WHERE id=true AND (lease_until IS NULL OR lease_until<now());
 RETURN FOUND;
END; $$;
CREATE OR REPLACE FUNCTION public.fno_release_order_tick(_token uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN UPDATE public.fno_order_worker_config SET lease_token=NULL,lease_until=NULL WHERE lease_token=_token; PERFORM public.fno_sync_order_schedule(); END; $$;
CREATE OR REPLACE FUNCTION public.fno_order_candidates(_after uuid DEFAULT NULL,_limit integer DEFAULT 100) RETURNS TABLE(user_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT DISTINCT o.user_id FROM public.fno_orders o WHERE o.status IN ('pending','open') AND (_after IS NULL OR o.user_id>_after) ORDER BY o.user_id LIMIT LEAST(GREATEST(_limit,1),200); $$;
CREATE OR REPLACE FUNCTION public.fno_commit_order_account(_user_id uuid,_expected_version integer,_state jsonb,_orders jsonb,_trades jsonb,_events jsonb) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v integer; e jsonb;
BEGIN
 v:=public.fno_commit_account(_user_id,_expected_version,_state,_orders,_trades);
 IF v IS NULL THEN RETURN NULL; END IF;
 FOR e IN SELECT value FROM jsonb_array_elements(_events) LOOP
   IF e->>'category'<>'bracket_entry' AND COALESCE(e->>'reason','') NOT IN ('user','oco','position_closed') THEN
    INSERT INTO public.fno_order_events(event_key,user_id,event) VALUES('fno_'||(e->>'type')||':'||(e->>'orderId'),_user_id,e) ON CONFLICT DO NOTHING;
   END IF;
 END LOOP;
 PERFORM public.fno_sync_order_schedule();
 RETURN v;
END; $$;
CREATE OR REPLACE FUNCTION public.fno_claim_order_events(_token uuid,_limit integer DEFAULT 50) RETURNS SETOF public.fno_order_events LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
 WITH picked AS (SELECT event_key FROM public.fno_order_events WHERE attempts<3 AND (status='pending' OR (status='sending' AND claimed_at<now()-interval '2 minutes')) ORDER BY created_at LIMIT LEAST(GREATEST(_limit,1),50) FOR UPDATE SKIP LOCKED)
 UPDATE public.fno_order_events e SET status='sending',claim_token=_token,claimed_at=now(),attempts=attempts+1 FROM picked WHERE picked.event_key=e.event_key RETURNING e.*;
$$;
REVOKE ALL ON FUNCTION public.fno_sync_order_schedule(), public.fno_order_schedule_changed(), public.fno_dispatch_order_tick(), public.fno_claim_order_tick(uuid), public.fno_release_order_tick(uuid), public.fno_order_candidates(uuid,integer), public.fno_commit_order_account(uuid,integer,jsonb,jsonb,jsonb,jsonb), public.fno_claim_order_events(uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fno_sync_order_schedule(), public.fno_order_schedule_changed(), public.fno_dispatch_order_tick(), public.fno_claim_order_tick(uuid), public.fno_release_order_tick(uuid), public.fno_order_candidates(uuid,integer), public.fno_commit_order_account(uuid,integer,jsonb,jsonb,jsonb,jsonb), public.fno_claim_order_events(uuid,integer) TO service_role;
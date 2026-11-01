-- Records one idempotent execution row per filled order inside the atomic account commit,
-- so Realtime clients see fills without polling and replays of the same fill are no-ops.
CREATE OR REPLACE FUNCTION public.fno_commit_order_account(_user_id uuid,_expected_version integer,_state jsonb,_orders jsonb,_trades jsonb,_events jsonb) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v integer; e jsonb; o jsonb; exec_id uuid;
BEGIN
 v:=public.fno_commit_account(_user_id,_expected_version,_state,_orders,_trades);
 IF v IS NULL THEN RETURN NULL; END IF;
 FOR e IN SELECT value FROM jsonb_array_elements(_events) LOOP
   IF e->>'category'<>'bracket_entry' AND COALESCE(e->>'reason','') NOT IN ('user','oco','position_closed') THEN
    INSERT INTO public.fno_order_events(event_key,user_id,event) VALUES('fno_'||(e->>'type')||':'||(e->>'orderId'),_user_id,e) ON CONFLICT DO NOTHING;
   END IF;
   IF e->>'type'='filled' THEN
     SELECT value INTO o FROM jsonb_array_elements(_orders) WHERE value->>'id' = e->>'orderId' LIMIT 1;
     IF o IS NOT NULL AND (o->>'status')='filled' THEN
       exec_id := md5('exec:'||(e->>'orderId'))::uuid;
       INSERT INTO public.processed_executions(execution_id) VALUES(exec_id) ON CONFLICT DO NOTHING;
       IF FOUND THEN
         INSERT INTO public.executions(execution_id,order_id,user_id,qty,price,snapshot_json)
           VALUES(exec_id,(e->>'orderId')::uuid,_user_id,(o->>'lots')::integer,
                  COALESCE(NULLIF(e->>'price','')::numeric,(o->>'executed_price')::numeric),o);
         UPDATE public.fno_orders SET filled_qty=(o->>'lots')::integer, remaining_qty=0,
           avg_fill_price=COALESCE(NULLIF(e->>'price','')::numeric,(o->>'executed_price')::numeric)
         WHERE id=(e->>'orderId')::uuid;
       END IF;
     END IF;
   END IF;
 END LOOP;
 PERFORM public.fno_sync_order_schedule();
 RETURN v;
END; $$;
REVOKE ALL ON FUNCTION public.fno_commit_order_account(uuid,integer,jsonb,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fno_commit_order_account(uuid,integer,jsonb,jsonb,jsonb,jsonb) TO service_role;
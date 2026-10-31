ALTER TABLE public.paper_positions ADD COLUMN unpledge_remaining numeric NOT NULL DEFAULT 0;
DO $$ DECLARE d text; BEGIN
 SELECT pg_get_functiondef('public.pt_market_buy(uuid,text,text,numeric,numeric,numeric,jsonb,text,uuid,uuid,numeric)'::regprocedure) INTO d;
 d:=replace(d,'_lev:=COALESCE((_ms->>CASE WHEN _market=''crypto'' THEN ''crypto_leverage'' ELSE ''stock_leverage'' END)::numeric,1);','_lev:=LEAST(10,GREATEST(1,COALESCE((_ms->>CASE WHEN _market=''crypto'' THEN ''crypto_leverage'' ELSE ''stock_leverage'' END)::numeric,1)));');
 d:=replace(d,'margin_settings=_ms,borrowed_notional=_borrowed,collateral=_total/_lev','margin_settings=_ms,borrowed_notional=_borrowed,collateral=_total/_lev,unpledge_remaining=CASE WHEN _market=''stock'' AND _lev>1 THEN COALESCE((_ms->>''unpledge_charge'')::numeric,0) ELSE 0 END'); EXECUTE d;
 SELECT pg_get_functiondef('public.pt_market_sell(uuid,text,text,uuid,numeric,numeric,numeric,jsonb,uuid)'::regprocedure) INTO d;
 d:=replace(d,'COALESCE((_pos.margin_settings->>''unpledge_charge'')::numeric,0)*(_take/_pos.quantity)','_pos.unpledge_remaining*(_take/_pos.quantity)');
 d:=replace(d,'SET borrowed_notional=borrowed_notional*(1-_take/quantity),','SET unpledge_remaining=unpledge_remaining*(1-_take/quantity),borrowed_notional=borrowed_notional*(1-_take/quantity),'); EXECUTE d;
END $$;
CREATE OR REPLACE FUNCTION public.capture_fno_journal_trade() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE lot numeric;
BEGIN
 SELECT (p->>'lotSize')::numeric INTO lot FROM public.fno_paper_accounts a CROSS JOIN LATERAL jsonb_array_elements(a.state->'history') p WHERE a.user_id=NEW.user_id AND p->>'id'=NEW.position_id::text LIMIT 1;
 INSERT INTO public.tool_closed_trades(user_id,journal_key,market,source_trade_id,symbol,entry_price,exit_price,quantity,realized_pnl,currency,opened_at,closed_at,details)
 VALUES(NEW.user_id,'fno:'||NEW.id,'fno',NEW.id,NEW.instrument,CASE WHEN jsonb_array_length(NEW.legs)=1 THEN (NEW.legs->0->>'entryPrice')::numeric END,CASE WHEN jsonb_array_length(NEW.legs)=1 THEN (NEW.exit_prices->>0)::numeric END,CASE WHEN lot IS NOT NULL THEN (SELECT sum((v->>'lots')::numeric*lot) FROM jsonb_array_elements(NEW.legs) v) END,NEW.realized,'INR',NEW.opened_at,NEW.closed_at,jsonb_build_object('legs',NEW.legs,'exit_prices',NEW.exit_prices,'lot_size',lot,'charges',NEW.charges,'expiry',NEW.expiry,'strategy',NEW.strategy_name)) ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
DO $$
DECLARE u uuid:='4721380c-54d9-433b-8a5a-1797785abf36'; pos uuid:=gen_random_uuid(); ord uuid:=gen_random_uuid(); r jsonb; v numeric; prior text;
BEGIN
 prior:=current_setting('request.jwt.claims',true);
 BEGIN
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
 UPDATE public.portfolio_balance SET balance=100000,locked_balance=0 WHERE user_id=u AND market='stock';
 IF NOT FOUND THEN RAISE EXCEPTION 'Requester balance unavailable'; END IF;
 PERFORM set_config('app.tools_order_margin','{"stock_leverage":5,"crypto_leverage":5,"stock_interest_pct":0,"pledge_charge":10,"unpledge_charge":20}',true);
 r:=public.pt_market_buy(u,'stock','TOOLS_TEST',100,100,0,'{}','INR',gen_random_uuid(),pos,0);
 IF r->>'result'<>'success' OR (r->>'balance')::numeric<>97990 THEN RAISE EXCEPTION '5x debit invariant failed: %',r; END IF;
 SELECT borrowed_notional INTO v FROM public.paper_positions WHERE id=pos; IF v<>8000 THEN RAISE EXCEPTION 'Borrowed principal invariant failed'; END IF;
 r:=public.pt_market_sell(u,'stock','TOOLS_TEST',pos,110,50,0,'{}',gen_random_uuid());
 IF r->>'result'<>'success' OR (r->>'net_amount')::numeric<>1490 OR (r->>'pnl')::numeric<>485 THEN RAISE EXCEPTION 'Partial repay invariant failed: %',r; END IF;
 r:=public.pt_market_sell(u,'stock','TOOLS_TEST',pos,110,50,0,'{}',gen_random_uuid());
 IF (r->>'balance')::numeric<>100970 OR (r->>'pnl')::numeric<>485 THEN RAISE EXCEPTION 'Final repay invariant failed: %',r; END IF;
 SELECT count(*) INTO v FROM public.tool_closed_trades WHERE user_id=u AND symbol='TOOLS_TEST' AND entry_price=100 AND opened_at IS NOT NULL; IF v<>2 THEN RAISE EXCEPTION 'Journal allocation invariant failed'; END IF;
 PERFORM set_config('app.tools_order_margin','{}',true);
 INSERT INTO public.limit_orders(id,user_id,symbol,stock_name,side,order_type,order_category,limit_price,quantity,locked_amount,status) VALUES(ord,u,'TOOLS_LIMIT','Tools test','buy','limit','limit',100,100,2000,'open');
 UPDATE public.limit_orders SET margin_settings='{"stock_leverage":5,"pledge_charge":0,"unpledge_charge":0,"stock_interest_pct":0}' WHERE id=ord;
 UPDATE public.portfolio_balance SET locked_balance=2000 WHERE user_id=u AND market='stock';
 r:=public.execute_limit_buy_order(u,ord,90);IF r->>'result'<>'success' OR (r->>'balance')::numeric<>99170 OR (r->>'locked_balance')::numeric<>0 THEN RAISE EXCEPTION 'Limit snapshot invariant failed: %',r; END IF;
 r:=public.execute_limit_buy_order(u,ord,90);IF r->>'result'<>'already_final_or_not_found' THEN RAISE EXCEPTION 'Limit duplicate invariant failed'; END IF;
 r:=public.pt_market_sell(u,'stock','TOOLS_LIMIT',NULL,90,100,0,'{}',gen_random_uuid());IF (r->>'balance')::numeric<>100970 THEN RAISE EXCEPTION 'Limit loan repayment failed: %',r; END IF;
 RAISE EXCEPTION USING ERRCODE='ZT001',MESSAGE='rollback successful isolated invariant tests';
 EXCEPTION WHEN SQLSTATE 'ZT001' THEN NULL; END;
 PERFORM set_config('request.jwt.claims',COALESCE(prior,''),true);PERFORM set_config('app.tools_order_margin','',true);
END $$;
REVOKE ALL ON FUNCTION public.capture_fno_journal_trade() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.capture_fno_journal_trade() TO service_role;
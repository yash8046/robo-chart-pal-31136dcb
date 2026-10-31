DO $$
DECLARE d text;
BEGIN
 SELECT pg_get_functiondef('public.pt_market_buy(uuid,text,text,numeric,numeric,numeric,jsonb,text,uuid,uuid,numeric)'::regprocedure) INTO d;
 d:=replace(d,'  _available numeric;','  _available numeric; _ms jsonb; _lev numeric; _borrowed numeric; _funding numeric;');
 d:=replace(d,'  _debit := _total + _charges;',E'  _ms:=public.tools_effective_margin(_user_id);\n  _lev:=COALESCE((_ms->>CASE WHEN _market=''crypto'' THEN ''crypto_leverage'' ELSE ''stock_leverage'' END)::numeric,1);\n  _borrowed:=_total-_total/_lev;\n  _funding:=CASE WHEN _market=''stock'' AND _lev>1 THEN COALESCE((_ms->>''pledge_charge'')::numeric,0) ELSE 0 END;\n  _charges:=_charges+_funding;\n  _debit:=_total/_lev+_charges;');
 d:=replace(d,E'  UPDATE public.portfolio_balance\n  SET balance = balance - _debit,',E'  UPDATE public.paper_positions SET margin_settings=_ms,borrowed_notional=_borrowed,collateral=_total/_lev WHERE id=_position_id;\n  UPDATE public.portfolio_balance\n  SET balance = balance - _debit,');
 EXECUTE d;
 SELECT pg_get_functiondef('public.pt_market_sell(uuid,text,text,uuid,numeric,numeric,numeric,jsonb,uuid)'::regprocedure) INTO d;
 d:=replace(d,'  _sym text;',E'  _sym text; _borrowed numeric:=0; _interest numeric:=0; _funding numeric; _entries jsonb:=''[]'';');
 d:=replace(d,E'    _currency := COALESCE(NULLIF(_pos.currency,\'\'), _currency);',E'    _currency := COALESCE(NULLIF(_pos.currency,\'\'), _currency);\n    _borrowed:=_borrowed+_pos.borrowed_notional*(_take/_pos.quantity);\n    _funding:=CASE WHEN _market=''stock'' AND _pos.borrowed_notional>0 THEN _pos.borrowed_notional*(_take/_pos.quantity)*COALESCE((_pos.margin_settings->>''stock_interest_pct'')::numeric,0)/100*GREATEST(0,extract(epoch from now()-_pos.created_at))/86400/365 + COALESCE((_pos.margin_settings->>''unpledge_charge'')::numeric,0)*(_take/_pos.quantity) ELSE 0 END;\n    _interest:=_interest+_funding;\n    _entries:=_entries||jsonb_build_array(jsonb_build_object(''position_id'',_pos.id,''entry_price'',_pos.entry_price,''quantity'',_take,''opened_at'',_pos.created_at,''funding'',_funding,''borrowed'',_pos.borrowed_notional*(_take/_pos.quantity)));');
 d:=replace(d,'      SET quantity = quantity - _take,','      SET borrowed_notional=borrowed_notional*(1-_take/quantity),collateral=collateral*(1-_take/quantity),quantity = quantity - _take,');
 d:=replace(d,'  _net := _total - _charges;',E'  _charges:=_charges+_interest;\n  _breakdown:=COALESCE(_breakdown,''{}'')||jsonb_build_object(''funding'',_interest,''entry_allocations'',_entries);\n  _net:=_total-_charges-_borrowed;');
 d:=replace(d,'  UPDATE public.portfolio_balance SET balance = balance + _net,',E'  UPDATE public.tool_closed_trades SET entry_price=(SELECT sum((v->>''entry_price'')::numeric*(v->>''quantity'')::numeric)/_quantity FROM jsonb_array_elements(_entries) v),opened_at=(SELECT min((v->>''opened_at'')::timestamptz) FROM jsonb_array_elements(_entries) v),details=details||jsonb_build_object(''entry_allocations'',_entries,''funding'',_interest) WHERE user_id=_user_id AND journal_key=_market||'':''||_trade_id;\n  UPDATE public.portfolio_balance SET balance = balance + _net,');
 EXECUTE d;
END $$;
REVOKE EXECUTE ON FUNCTION public.pt_market_buy(uuid,text,text,numeric,numeric,numeric,jsonb,text,uuid,uuid,numeric),public.pt_market_sell(uuid,text,text,uuid,numeric,numeric,numeric,jsonb,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pt_market_buy(uuid,text,text,numeric,numeric,numeric,jsonb,text,uuid,uuid,numeric),public.pt_market_sell(uuid,text,text,uuid,numeric,numeric,numeric,jsonb,uuid) TO service_role;
CREATE FUNCTION public.tools_snapshot_order_margin() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN NEW.margin_settings:=public.tools_effective_margin(NEW.user_id); RETURN NEW; END $$;
CREATE TRIGGER tools_stock_order_margin BEFORE INSERT ON public.limit_orders FOR EACH ROW EXECUTE FUNCTION public.tools_snapshot_order_margin();
CREATE TRIGGER tools_crypto_order_margin BEFORE INSERT ON public.crypto_limit_orders FOR EACH ROW EXECUTE FUNCTION public.tools_snapshot_order_margin();
REVOKE ALL ON FUNCTION public.tools_snapshot_order_margin() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tools_snapshot_order_margin() TO service_role;
CREATE FUNCTION public.tools_commit_breadth(_market text,_owner uuid,_snapshot jsonb) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE prior bigint; net_value integer:=(_snapshot->>'advancers')::integer-(_snapshot->>'decliners')::integer; day_value date:=(_snapshot->>'session_date')::date;
BEGIN
 PERFORM 1 FROM public.market_breadth_leases WHERE market=_market AND owner=_owner AND lease_until>now() FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT cumulative_ad INTO prior FROM public.market_breadth_snapshots WHERE market=_market AND session_date=day_value ORDER BY bucket_at DESC LIMIT 1;
 INSERT INTO public.market_breadth_snapshots(market,bucket_at,session_date,advancers,decliners,unchanged,expected,missing,source_at,source_to,net,cumulative_ad,details)
 VALUES(_market,(_snapshot->>'bucket_at')::timestamptz,day_value,(_snapshot->>'advancers')::integer,(_snapshot->>'decliners')::integer,(_snapshot->>'unchanged')::integer,(_snapshot->>'expected')::integer,(_snapshot->>'missing')::integer,(_snapshot->>'source_at')::timestamptz,(_snapshot->>'source_to')::timestamptz,net_value,COALESCE(prior,0)+net_value,COALESCE(_snapshot->'details','{}')) ON CONFLICT DO NOTHING;
 UPDATE public.market_breadth_leases SET lease_until=now()+interval '3 minutes' WHERE market=_market AND owner=_owner;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.tools_commit_breadth(text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tools_commit_breadth(text,uuid,jsonb) TO service_role;
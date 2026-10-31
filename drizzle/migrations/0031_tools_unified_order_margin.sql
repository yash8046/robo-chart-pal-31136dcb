DO $$ DECLARE d text; p record; BEGIN
 SELECT pg_get_functiondef('public.pt_market_buy(uuid,text,text,numeric,numeric,numeric,jsonb,text,uuid,uuid,numeric)'::regprocedure) INTO d;
 d:=replace(d,'_ms:=public.tools_effective_margin(_user_id);',E'_ms:=COALESCE(NULLIF(current_setting(''app.tools_order_margin'',true),'''')::jsonb,public.tools_effective_margin(_user_id));');
 EXECUTE d;
 FOR p IN SELECT oid FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='place_limit_buy_order' LOOP
 SELECT pg_get_functiondef(p.oid) INTO d;
 IF position('_cost := _limit_price * _quantity;' IN d)>0 THEN
 d:=replace(d,'_cost := _limit_price * _quantity;','_cost := _limit_price * _quantity / COALESCE((public.tools_effective_margin(_user_id)->>''stock_leverage'')::numeric,1) + COALESCE((public.tools_effective_margin(_user_id)->>''pledge_charge'')::numeric,0);');
 ELSIF position('_required_amount := _limit_price * _quantity;' IN d)>0 THEN
 d:=replace(d,'_required_amount := _limit_price * _quantity;','_required_amount := _limit_price * _quantity / COALESCE((public.tools_effective_margin(_user_id)->>''stock_leverage'')::numeric,1) + COALESCE((public.tools_effective_margin(_user_id)->>''pledge_charge'')::numeric,0);');
 END IF;
 EXECUTE d;
 END LOOP;
 SELECT pg_get_functiondef('public.pt_crypto_place_order(uuid,uuid,text,text,text,numeric,numeric,numeric,numeric,text,numeric,numeric,uuid,uuid,timestamptz)'::regprocedure) INTO d;
 d:=replace(d,E'  IF _side = ''buy'' THEN',E'  IF _side = ''buy'' THEN\n    _lock_amount:=_account_price_inr*_quantity/COALESCE((public.tools_effective_margin(_user_id)->>''crypto_leverage'')::numeric,1);');
 EXECUTE d;
 SELECT pg_get_functiondef('public.pt_crypto_fill_order(uuid,uuid,numeric,numeric,numeric,jsonb)'::regprocedure) INTO d;
 IF position('_res := public.pt_market_buy' IN d)=0 THEN RAISE EXCEPTION 'Crypto fill seam missing'; END IF;
 d:=replace(d,'_res := public.pt_market_buy',E'PERFORM set_config(''app.tools_order_margin'',_o.margin_settings::text,true);\n    _res := public.pt_market_buy');
 EXECUTE d;
END $$;
CREATE OR REPLACE FUNCTION public.execute_limit_buy_order(_user_id uuid,_order_id uuid,_current_price numeric,_reason text DEFAULT 'limit_triggered') RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE o public.limit_orders%ROWTYPE; r jsonb;
BEGIN
 IF auth.role()<>'service_role' THEN RAISE EXCEPTION 'forbidden'; END IF;
 SELECT * INTO o FROM public.limit_orders WHERE id=_order_id AND user_id=_user_id AND side='buy' AND status IN ('pending','open','triggered') FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('result','already_final_or_not_found'); END IF;
 IF _current_price IS NULL OR _current_price<=0 THEN RETURN jsonb_build_object('error','invalid_price'); END IF;
 IF _reason NOT IN ('market_fallback','timeout_market_fill','force_fill') AND _current_price>o.limit_price THEN RETURN jsonb_build_object('error','price_above_limit'); END IF;
 PERFORM set_config('app.tools_order_margin',o.margin_settings::text,true);
 r:=public.pt_market_buy(_user_id,'stock',upper(o.symbol),_current_price,o.quantity,0,'{}',COALESCE(o.price_currency,'INR'),gen_random_uuid(),gen_random_uuid(),o.locked_amount);
 IF r->>'result'<>'success' THEN RETURN r; END IF;
 UPDATE public.limit_orders SET status='filled',executed_price=_current_price,avg_fill_price=_current_price,filled_quantity=o.quantity,remaining_quantity=0,executed_at=now(),updated_at=now(),last_status_reason=_reason WHERE id=o.id;
 RETURN r||jsonb_build_object('fill_price',_current_price,'cost',r->'net_amount','reason',_reason);
END $$;
CREATE OR REPLACE FUNCTION public.execute_limit_sell_order(_user_id uuid,_order_id uuid,_current_price numeric,_reason text DEFAULT 'limit_triggered') RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE o public.limit_orders%ROWTYPE; r jsonb;
BEGIN
 IF auth.role()<>'service_role' THEN RAISE EXCEPTION 'forbidden'; END IF;
 SELECT * INTO o FROM public.limit_orders WHERE id=_order_id AND user_id=_user_id AND side='sell' AND status IN ('pending','open','triggered') FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('result','already_final_or_not_found'); END IF;
 IF _reason NOT IN ('market_fallback','timeout_market_fill','force_fill') AND _current_price<o.limit_price THEN RETURN jsonb_build_object('error','price_below_limit'); END IF;
 r:=public.pt_market_sell(_user_id,'stock',o.symbol,NULL,_current_price,o.quantity,0,'{}',gen_random_uuid());
 IF r->>'result'<>'success' THEN RETURN r; END IF;
 UPDATE public.limit_orders SET status='filled',executed_price=_current_price,avg_fill_price=_current_price,filled_quantity=o.quantity,remaining_quantity=0,executed_at=now(),updated_at=now(),last_status_reason=_reason WHERE id=o.id;
 RETURN r||jsonb_build_object('proceeds',r->'net_amount','reason',_reason);
END $$;
DO $$ DECLARE d text; BEGIN
 SELECT pg_get_functiondef('public.place_bracket_order(uuid,text,text,text,numeric,numeric,numeric,numeric,text)'::regprocedure) INTO d;
 d:=replace(d,'  _total numeric;','  _total numeric; _res jsonb;');
 d:=replace(d,'  _total := _entry_price * _quantity;','  _total := _entry_price * _quantity / COALESCE((public.tools_effective_margin(_user_id)->>''stock_leverage'')::numeric,1) + COALESCE((public.tools_effective_margin(_user_id)->>''pledge_charge'')::numeric,0);');
 d:=replace(d,'  UPDATE public.portfolio_balance SET balance = balance - _total, updated_at = now() WHERE id = _bal.id;',E'  _res:=public.pt_market_buy(_user_id,''stock'',_symbol,_entry_price,_quantity,0,''{}'',''INR'',gen_random_uuid(),gen_random_uuid(),0);\n  IF _res->>''result''<>''success'' THEN RETURN _res; END IF;');
 d:=replace(d,E'  INSERT INTO public.paper_positions (user_id, symbol, side, entry_price, quantity, current_price, market, currency)\n  VALUES (_user_id, _symbol, ''long'', _entry_price, _quantity, _entry_price, ''stock'', ''INR'');\n  INSERT INTO public.paper_trades (user_id, symbol, side, price, quantity, total, market, currency)\n  VALUES (_user_id, _symbol, ''buy'', _entry_price, _quantity, _total, ''stock'', ''INR'');','');
 EXECUTE d;
END $$;
CREATE OR REPLACE FUNCTION public.execute_bracket_leg(_user_id uuid,_order_id uuid,_current_price numeric,_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE o public.limit_orders%ROWTYPE; parent public.limit_orders%ROWTYPE; pos public.paper_positions%ROWTYPE; r jsonb;
BEGIN
 IF auth.role()<>'service_role' THEN RAISE EXCEPTION 'forbidden'; END IF;
 PERFORM 1 FROM public.portfolio_balance WHERE user_id=_user_id AND market='stock' FOR UPDATE;
 SELECT * INTO o FROM public.limit_orders WHERE id=_order_id AND user_id=_user_id AND status IN ('open','triggered') FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('result','already_final_or_not_found'); END IF;
 IF o.bracket_group_id IS NULL THEN RETURN jsonb_build_object('error','not_a_bracket_order'); END IF;
 IF (o.order_category='stop_loss' AND _current_price>o.limit_price) OR (o.order_category='target' AND _current_price<o.limit_price) THEN RETURN jsonb_build_object('result','not_triggered'); END IF;
 SELECT * INTO parent FROM public.limit_orders WHERE id=o.parent_order_id AND user_id=_user_id;
 SELECT * INTO pos FROM public.paper_positions WHERE user_id=_user_id AND symbol=o.symbol AND market='stock' AND side='long' AND quantity>=o.quantity ORDER BY (entry_price=COALESCE(parent.executed_price,parent.limit_price)) DESC,created_at LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','position_not_found'); END IF;
 r:=public.pt_market_sell(_user_id,'stock',o.symbol,pos.id,_current_price,o.quantity,0,'{}',gen_random_uuid());
 IF r->>'result'<>'success' THEN RETURN r; END IF;
 UPDATE public.limit_orders SET status='cancelled',cancelled_at=now(),updated_at=now(),last_status_reason='sibling_triggered' WHERE user_id=_user_id AND bracket_group_id=o.bracket_group_id AND id<>o.id AND status IN ('open','triggered');
 UPDATE public.limit_orders SET status='filled',executed_price=_current_price,avg_fill_price=_current_price,filled_quantity=o.quantity,remaining_quantity=0,executed_at=now(),updated_at=now(),last_status_reason=_reason WHERE id=o.id;
 RETURN r||jsonb_build_object('fill_price',_current_price,'reason',_reason);
END $$;
REVOKE ALL ON FUNCTION public.execute_limit_buy_order(uuid,uuid,numeric,text),public.execute_limit_sell_order(uuid,uuid,numeric,text),public.execute_bracket_leg(uuid,uuid,numeric,text),public.place_bracket_order(uuid,text,text,text,numeric,numeric,numeric,numeric,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.execute_limit_buy_order(uuid,uuid,numeric,text),public.execute_limit_sell_order(uuid,uuid,numeric,text),public.execute_bracket_leg(uuid,uuid,numeric,text),public.place_bracket_order(uuid,text,text,text,numeric,numeric,numeric,numeric,text) TO service_role;
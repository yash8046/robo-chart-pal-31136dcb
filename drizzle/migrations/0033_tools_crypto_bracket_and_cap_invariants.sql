DO $$
DECLARE u uuid:='4721380c-54d9-433b-8a5a-1797785abf36'; pos uuid:=gen_random_uuid(); ord uuid:=gen_random_uuid(); r jsonb; v numeric; parent uuid; sl uuid; tp uuid; i integer; prior text;
BEGIN
 prior:=current_setting('request.jwt.claims',true);
 BEGIN
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
 UPDATE public.portfolio_balance SET balance=100000,locked_balance=0 WHERE user_id=u AND market='stock';
 PERFORM set_config('app.tools_order_margin','{}',true);
 r:=public.pt_crypto_place_order(u,ord,'TOOLSCRYPTOUSDT','buy','limit',100,100,10,1000,'INR',NULL,NULL,NULL,NULL,now()+interval '1 day');
 IF r->>'result'<>'success' THEN RAISE EXCEPTION 'Crypto placement failed %',r; END IF;
 UPDATE public.crypto_limit_orders SET margin_settings='{"crypto_leverage":5}' WHERE id=ord;
 UPDATE public.portfolio_balance SET locked_balance=200 WHERE user_id=u AND market='stock';
 UPDATE public.crypto_limit_orders SET locked_amount=200 WHERE id=ord;
 r:=public.pt_crypto_fill_order(u,ord,90,90,0,'{}');
 IF r->>'result'<>'success' OR (r->>'balance')::numeric<>99820 OR (r->>'locked_balance')::numeric<>0 THEN RAISE EXCEPTION 'Crypto leveraged fill failed %',r; END IF;
 r:=public.pt_crypto_fill_order(u,ord,90,90,0,'{}');IF r->>'result'<>'already_final_or_not_found' THEN RAISE EXCEPTION 'Crypto duplicate fill'; END IF;
 r:=public.pt_market_sell(u,'crypto','TOOLSCRYPTOUSDT',NULL,100,10,0,'{}',gen_random_uuid());IF (r->>'balance')::numeric<>100100 OR (r->>'pnl')::numeric<>100 THEN RAISE EXCEPTION 'Crypto repayment failed %',r; END IF;
 PERFORM set_config('app.tools_order_margin','{}',true);
 UPDATE public.portfolio_balance SET balance=100000,locked_balance=0 WHERE user_id=u AND market='stock';
 r:=public.place_bracket_order(u,'TOOLS_BRACKET',NULL,'Tools bracket',100,10,80,120,'buy');IF r->>'result'<>'success' THEN RAISE EXCEPTION 'Bracket place failed %',r; END IF;
 sl:=(r->>'sl_order_id')::uuid;tp:=(r->>'tp_order_id')::uuid;
 SELECT balance INTO v FROM public.portfolio_balance WHERE user_id=u AND market='stock';IF v<>99000 THEN RAISE EXCEPTION 'Bracket double debit %',v; END IF;
 r:=public.execute_bracket_leg(u,sl,80,'stop_loss');IF r->>'result'<>'success' OR (r->>'balance')::numeric<>99800 THEN RAISE EXCEPTION 'Bracket close failed %',r; END IF;
 r:=public.execute_bracket_leg(u,tp,120,'target');IF r->>'result'<>'already_final_or_not_found' THEN RAISE EXCEPTION 'Bracket OCO failed %',r; END IF;
 FOR i IN 1..20 LOOP INSERT INTO public.journal_tags(user_id,name) VALUES(u,'tools-test-'||i); END LOOP;
 BEGIN INSERT INTO public.journal_tags(user_id,name) VALUES(u,'tools-test-21');RAISE EXCEPTION USING ERRCODE='ZT002',MESSAGE='Tag cap failed';EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Maximum 20 tags%' THEN RAISE; END IF; END;
 RAISE EXCEPTION USING ERRCODE='ZT001',MESSAGE='rollback validated crypto, bracket and tag-cap tests';
 EXCEPTION WHEN SQLSTATE 'ZT001' THEN NULL; END;
 PERFORM set_config('request.jwt.claims',COALESCE(prior,''),true);PERFORM set_config('app.tools_order_margin','',true);
END $$;
COMMENT ON TABLE public.custom_margin_audit IS 'Owned Pro margin changes; admin users.read policy audits before/after settings. Accounting invariants verified with rollback-only transactions.';
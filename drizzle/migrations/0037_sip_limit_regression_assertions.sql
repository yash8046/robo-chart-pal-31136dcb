DO $test$
DECLARE p public.sip_plans%rowtype; rejected boolean:=false;
BEGIN
 -- An existing over-cap account reproduces the former global scheduler failure.
 SELECT sp.* INTO p FROM public.sip_plans sp WHERE sp.status='active' AND sp.user_id='e4db4540-30c0-4e46-88f9-888e2749faf0' AND sp.asset_type='stock' ORDER BY sp.created_at LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'SIP regression fixture missing'; END IF;
 BEGIN
  UPDATE public.sip_plans SET next_run_at=next_run_at WHERE id=p.id;
  RAISE EXCEPTION 'rollback-test-only' USING ERRCODE='ZX001';
 EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL;
 END;
 BEGIN
  p.id:=gen_random_uuid();
  INSERT INTO public.sip_plans SELECT p.*;
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='SIP plan limit reached for current plan.' THEN rejected:=true; ELSE RAISE; END IF;
 END;
 IF NOT rejected THEN RAISE EXCEPTION 'New active SIP bypassed the unchanged plan cap'; END IF;
END $test$;
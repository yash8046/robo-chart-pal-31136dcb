DO $mig$
DECLARE _oid oid; _def text; _new text;
BEGIN
  SELECT p.oid INTO _oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.proname='mark_google_play_entitlement_state';
  _def := pg_get_functiondef(_oid);
  _new := replace(_def,
$a$    RETURN jsonb_build_object('kept_premium', true, 'status', _local_status, 'expiry', _expiry_time, 'google_state', _google_state);$a$,
$b$    -- BILLING FIX: record Google's confirmed expiry on this purchase so the
    -- monthly refill can see a genuine same-token renewal. Rows still awaiting
    -- their first confirmed grant are left for the purchase pipeline.
    UPDATE public.google_play_purchases
       SET expires_at = _expiry_time,
           verified_at = _now,
           purchase_state = CASE WHEN purchase_state = 'credited_pending_verification' THEN 'credits_granted' ELSE purchase_state END,
           updated_at = _now
     WHERE purchase_token = _purchase_token AND _expiry_time IS NOT NULL
       AND purchase_state <> 'pending_verification';

    RETURN jsonb_build_object('kept_premium', true, 'status', _local_status, 'expiry', _expiry_time, 'google_state', _google_state);$b$);
  IF position('monthly refill can see a genuine same-token renewal' IN _new) = 0 THEN
    RAISE EXCEPTION 'patch did not apply';
  END IF;
  EXECUTE _new;
END
$mig$;
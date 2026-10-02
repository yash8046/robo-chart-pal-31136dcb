DO $mig$
DECLARE
  _oid oid; _def text; _new text;
BEGIN
  -- 1) process_google_play_payment (21-arg)
  SELECT p.oid INTO _oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.proname='process_google_play_payment' AND p.pronargs=21;
  _def := pg_get_functiondef(_oid);
  _new := replace(_def,
$a$    SELECT current_period_end INTO _existing_period_end FROM public.user_entitlements WHERE user_id = _user_id AND status IN ('active', 'grace', 'trial') LIMIT 1;
    IF _existing_period_end IS NOT NULL AND _existing_period_end > _effective_purchase_time THEN
      _effective_expires_at := GREATEST(_effective_expires_at, _existing_period_end + interval '1 month');
    END IF;
$a$,
$b$    -- BILLING FIX: an unverified subscription (store unreachable) never grants
    -- access or credits. The row is kept as pending_verification for retry;
    -- any previously store-confirmed entitlement is left untouched.
    IF _pending_verification THEN
      UPDATE public.google_play_purchases
         SET purchase_state = 'pending_verification', expires_at = NULL,
             raw_response = COALESCE(raw_response, '{}'::jsonb) || jsonb_build_object('awaiting_store_confirmation', true, 'deferred_at', now()),
             updated_at = now()
       WHERE purchase_token = _purchase_token
         AND purchase_state NOT IN ('credits_granted', 'duplicate_verified', 'credited_pending_verification', 'active_trial');
      SELECT current_period_end INTO _existing_period_end FROM public.user_entitlements
       WHERE user_id = _user_id AND status IN ('active', 'grace', 'trial') AND current_period_end > now() LIMIT 1;
      RETURN jsonb_build_object('success', true, 'status', 'pending_verification', 'pending', true, 'pendingVerification', true,
        'fallbackCredited', false, 'alreadyProcessed', false, 'duplicate', false, 'creditsAdded', 0, 'credits_added', 0,
        'dailyCreditsAdded', 0, 'monthlyCreditsAdded', 0, 'subscriptionActive', _existing_period_end IS NOT NULL,
        'expiryDate', _existing_period_end, 'payment_id', _purchase_token, 'order_id', _order_id);
    END IF;
    -- BILLING FIX: the store expiry is authoritative; never stack +1 month on
    -- top of an existing stored period.
$b$);
  _new := replace(_new,
    'current_period_end = GREATEST(COALESCE(public.user_entitlements.current_period_end, EXCLUDED.current_period_end), EXCLUDED.current_period_end),',
    'current_period_end = EXCLUDED.current_period_end,');
  IF _new = _def OR position('BILLING FIX: an unverified' IN _new) = 0 OR position('EXCLUDED.current_period_end,' IN _new) = 0 THEN
    RAISE EXCEPTION 'process_google_play_payment patch did not apply';
  END IF;
  EXECUTE _new;

  -- 2) mark_google_play_entitlement_state
  SELECT p.oid INTO _oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.proname='mark_google_play_entitlement_state';
  _def := pg_get_functiondef(_oid);
  _new := replace(_def,
$a$  ELSIF _google_state = 'SUBSCRIPTION_STATE_ON_HOLD' THEN
    _local_status := 'on_hold';
    _keep_premium := _still_entitled;$a$,
$b$  ELSIF _google_state = 'SUBSCRIPTION_STATE_ON_HOLD' THEN
    -- BILLING FIX: on hold = payment failed; access ends immediately.
    _local_status := 'on_hold';
    _keep_premium := false;$b$);
  _new := replace(_new,
    'current_period_end = GREATEST(COALESCE(_expiry_time, current_period_end), COALESCE(current_period_end, _expiry_time)),',
$b$current_period_end = CASE
            WHEN _expiry_time IS NOT NULL AND (purchase_token IS NULL OR purchase_token = _purchase_token) THEN _expiry_time
            ELSE GREATEST(COALESCE(_expiry_time, current_period_end), COALESCE(current_period_end, _expiry_time)) END,$b$);
  _new := replace(_new,
    'SET billing_cycle_end = GREATEST(COALESCE(_expiry_time, billing_cycle_end), COALESCE(billing_cycle_end, _expiry_time)),',
$b$SET billing_cycle_end = CASE
          WHEN _expiry_time IS NOT NULL AND (_entitlement.id IS NULL OR _entitlement.purchase_token IS NULL OR _entitlement.purchase_token = _purchase_token) THEN _expiry_time
          ELSE GREATEST(COALESCE(_expiry_time, billing_cycle_end), COALESCE(billing_cycle_end, _expiry_time)) END,$b$);
  IF (length(_new) - length(replace(_new, 'BILLING FIX', ''))) / 11 <> 1
     OR position('_entitlement.purchase_token = _purchase_token) THEN _expiry_time' IN _new) = 0
     OR position('(purchase_token IS NULL OR purchase_token = _purchase_token) THEN _expiry_time' IN _new) = 0 THEN
    RAISE EXCEPTION 'mark_google_play_entitlement_state patch did not apply';
  END IF;
  EXECUTE _new;

  -- 3) ensure_credit_balance
  SELECT p.oid INTO _oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.proname='ensure_credit_balance';
  _def := pg_get_functiondef(_oid);
  _new := replace(_def, '  _ent_start timestamptz; _ent_end timestamptz;',
    E'  _ent_start timestamptz; _ent_end timestamptz;\n  _ent_source text; _store_end timestamptz;');
  _new := replace(_new, E'  SELECT e.current_period_start, e.current_period_end\n    INTO _ent_start, _ent_end',
    E'  SELECT e.current_period_start, e.current_period_end, e.source\n    INTO _ent_start, _ent_end, _ent_source');
  _new := replace(_new, E'  IF _plan_monthly > 0\n     AND _cycle_start IS NOT NULL',
$b$  -- BILLING FIX: for Google Play the stored date alone is not proof of renewal.
  -- Refill only inside a period Google has confirmed (verified purchase with a
  -- store expiry still in the future), capped at that confirmed expiry.
  IF _ent_source = 'google_play' THEN
    SELECT MAX(g.expires_at) INTO _store_end
      FROM public.google_play_purchases g
     WHERE g.user_id = _user_id AND g.product_type = 'subs'
       AND g.verified_at IS NOT NULL AND g.expires_at IS NOT NULL
       AND g.purchase_state NOT IN ('pending_verification','credited_pending_verification','on_hold','expired','revoked','processing_error','credit_grant_failed');
    IF _store_end IS NULL OR _store_end <= now() THEN
      _plan_monthly := 0;
    ELSE
      _cycle_end := LEAST(COALESCE(_cycle_end, _store_end), _store_end);
    END IF;
  END IF;

  IF _plan_monthly > 0
     AND _cycle_start IS NOT NULL$b$);
  IF position('_ent_source text; _store_end' IN _new) = 0 OR position('INTO _ent_start, _ent_end, _ent_source' IN _new) = 0
     OR position('BILLING FIX: for Google Play' IN _new) = 0 THEN
    RAISE EXCEPTION 'ensure_credit_balance patch did not apply';
  END IF;
  EXECUTE _new;
END
$mig$;
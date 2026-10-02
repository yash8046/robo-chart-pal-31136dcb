-- DRAFT (not applied). Google Play billing fix: no access/credits from unverified purchases, store expiry authoritative, ON_HOLD = no access, refill only within store-confirmed period.
CREATE OR REPLACE FUNCTION public.process_google_play_payment(
  _user_id uuid, _product_id text, _verified_product_id text, _product_type text,
  _purchase_token text, _order_id text, _purchase_state text,
  _acknowledged boolean, _consumed boolean, _expires_at timestamptz, _credits integer,
  _plan text DEFAULT NULL, _monthly_credits integer DEFAULT NULL, _daily_credits integer DEFAULT NULL,
  _credit_type text DEFAULT 'topup', _credit_bucket text DEFAULT 'topup',
  _credit_source text DEFAULT 'google_play_topup', _credit_reference_id text DEFAULT NULL,
  _raw_response jsonb DEFAULT '{}'::jsonb, _purchase_time timestamptz DEFAULT now(),
  _quantity integer DEFAULT 1
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $function$
DECLARE
  _existing public.google_play_purchases%ROWTYPE;
  _existing_purchase public.purchases%ROWTYPE;
  _grant jsonb;
  _daily_grant jsonb;
  _purchase_kind text := CASE WHEN _product_type = 'subs' THEN 'subscription' ELSE 'one_time' END;
  _effective_purchase_time timestamptz := COALESCE(_purchase_time, now());
  _existing_period_end timestamptz;
  _effective_expires_at timestamptz := CASE WHEN _product_type = 'subs' THEN COALESCE(_expires_at, COALESCE(_purchase_time, now()) + interval '1 month') ELSE _expires_at END;
  _safe_quantity integer := GREATEST(1, COALESCE(_quantity, 1));
  _reference text := COALESCE(_credit_reference_id, _purchase_token);
  _period_key text;
  _balance public.user_credit_balances%ROWTYPE;
  _balance_json jsonb := '{}'::jsonb;
  _credits_added integer := 0;
  _daily_added integer := 0;
  _subscription_active boolean := false;
  _pending_verification boolean := COALESCE((_raw_response->>'pendingVerification')::boolean, false);
  _is_trial boolean := (_product_type = 'subs' AND (COALESCE((_raw_response->>'isTrial')::boolean, false) OR COALESCE(_credits, 0) = 0));
  _entitlement_status text;
  _new_purchase_state text;
  _monthly_to_grant integer := 0;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RETURN jsonb_build_object('success', false, 'alreadyProcessed', false, 'creditsAdded', 0, 'credits_added', 0, 'subscriptionActive', false, 'expiryDate', null, 'error', 'forbidden');
  END IF;
  IF _user_id IS NULL OR _purchase_token IS NULL OR length(trim(_purchase_token)) = 0 THEN
    RETURN jsonb_build_object('success', false, 'alreadyProcessed', false, 'creditsAdded', 0, 'credits_added', 0, 'subscriptionActive', false, 'expiryDate', null, 'error', 'invalid_payment_payload');
  END IF;
  IF _product_type NOT IN ('subs', 'inapp') THEN
    RETURN jsonb_build_object('success', false, 'alreadyProcessed', false, 'creditsAdded', 0, 'credits_added', 0, 'subscriptionActive', false, 'expiryDate', null, 'error', 'invalid_product_type');
  END IF;

  IF _safe_quantity > 100 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_credit_amount', 'creditsAdded', 0, 'credits_added', 0);
  END IF;
  IF _product_type = 'inapp' AND COALESCE(_credits, 0) <= 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_credit_amount', 'creditsAdded', 0, 'credits_added', 0);
  END IF;
  IF _product_type = 'subs' AND COALESCE(_credits, 0) < 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_credit_amount', 'creditsAdded', 0, 'credits_added', 0);
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('google_play_payment:' || _purchase_token));
  PERFORM public.ensure_credit_balance(_user_id);

  SELECT * INTO _existing_purchase FROM public.purchases WHERE purchase_token = _purchase_token FOR UPDATE;
  IF FOUND THEN
    SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
    _balance_json := jsonb_build_object('daily', COALESCE(_balance.daily_credits, 0), 'monthly', COALESCE(_balance.monthly_credits, 0), 'topup', COALESCE(_balance.topup_credits, 0), 'bonus', COALESCE(_balance.bonus_credits, 0), 'total', COALESCE(_balance.daily_credits, 0) + COALESCE(_balance.monthly_credits, 0) + COALESCE(_balance.topup_credits, 0) + COALESCE(_balance.bonus_credits, 0));
    RETURN jsonb_build_object('success', true, 'status', 'already_processed', 'alreadyProcessed', true, 'duplicate', true, 'creditsAdded', 0, 'credits_added', 0, 'dailyCreditsAdded', 0, 'monthlyCreditsAdded', 0, 'quantity', COALESCE(_existing_purchase.quantity, 1), 'subscriptionActive', _existing_purchase.type = 'subscription' AND (_existing_purchase.expiry_time IS NULL OR _existing_purchase.expiry_time > now()), 'expiryDate', _existing_purchase.expiry_time, 'balance', _balance_json, 'payment_id', _purchase_token, 'order_id', COALESCE(_order_id, _existing_purchase.order_id));
  END IF;

  SELECT * INTO _existing FROM public.google_play_purchases WHERE purchase_token = _purchase_token FOR UPDATE;
  IF FOUND AND _existing.purchase_state IN ('credits_granted', 'duplicate_verified', 'credited_pending_verification', 'active_trial') THEN
    SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
    _balance_json := jsonb_build_object('daily', COALESCE(_balance.daily_credits, 0), 'monthly', COALESCE(_balance.monthly_credits, 0), 'topup', COALESCE(_balance.topup_credits, 0), 'bonus', COALESCE(_balance.bonus_credits, 0), 'total', COALESCE(_balance.daily_credits, 0) + COALESCE(_balance.monthly_credits, 0) + COALESCE(_balance.topup_credits, 0) + COALESCE(_balance.bonus_credits, 0));
    RETURN jsonb_build_object('success', true, 'status', _existing.purchase_state, 'alreadyProcessed', true, 'duplicate', true, 'pendingVerification', _existing.purchase_state = 'credited_pending_verification', 'fallbackCredited', _existing.purchase_state = 'credited_pending_verification', 'creditsAdded', 0, 'credits_added', 0, 'dailyCreditsAdded', 0, 'monthlyCreditsAdded', 0, 'quantity', COALESCE(_existing.quantity, 1), 'subscriptionActive', _existing.product_type = 'subs' AND (_existing.expires_at IS NULL OR _existing.expires_at > now()), 'expiryDate', _existing.expires_at, 'balance', _balance_json, 'payment_id', _purchase_token, 'order_id', COALESCE(_order_id, _existing.order_id));
  END IF;

  _new_purchase_state := CASE
    WHEN _pending_verification THEN 'pending_verification'
    WHEN _is_trial THEN 'active_trial'
    ELSE 'verified_pending_credit'
  END;

  INSERT INTO public.google_play_purchases (user_id, product_id, product_type, purchase_token, order_id, purchase_state, acknowledged, consumed, verified_at, expires_at, quantity, raw_response, updated_at)
  VALUES (_user_id, _product_id, _product_type, _purchase_token, _order_id, _new_purchase_state, _acknowledged, _consumed, CASE WHEN _pending_verification THEN NULL ELSE now() END, _effective_expires_at, _safe_quantity, _raw_response || jsonb_build_object('verified_product_id', _verified_product_id, 'quantity', _safe_quantity, 'is_trial', _is_trial, 'processing_started_at', now()), now())
  ON CONFLICT (purchase_token) DO UPDATE SET
    product_id = EXCLUDED.product_id,
    product_type = EXCLUDED.product_type,
    order_id = COALESCE(EXCLUDED.order_id, public.google_play_purchases.order_id),
    purchase_state = CASE WHEN public.google_play_purchases.purchase_state IN ('credits_granted', 'duplicate_verified', 'credited_pending_verification', 'active_trial') THEN public.google_play_purchases.purchase_state ELSE _new_purchase_state END,
    acknowledged = EXCLUDED.acknowledged,
    consumed = EXCLUDED.consumed,
    verified_at = CASE WHEN _pending_verification THEN public.google_play_purchases.verified_at ELSE now() END,
    expires_at = EXCLUDED.expires_at,
    quantity = GREATEST(public.google_play_purchases.quantity, EXCLUDED.quantity),
    raw_response = COALESCE(public.google_play_purchases.raw_response, '{}'::jsonb) || EXCLUDED.raw_response,
    updated_at = now();

  IF _product_type = 'subs' THEN
    IF _plan IS NULL OR _monthly_credits IS NULL OR _daily_credits IS NULL THEN
      UPDATE public.google_play_purchases SET purchase_state = 'processing_error', raw_response = COALESCE(raw_response, '{}'::jsonb) || jsonb_build_object('error', 'subscription_plan_details_missing', 'failed_at', now()), updated_at = now() WHERE purchase_token = _purchase_token;
      RETURN jsonb_build_object('success', false, 'error', 'subscription_plan_details_missing', 'retryable', true);
    END IF;

    -- BILLING FIX: an unverified subscription (store unreachable) never grants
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
    _period_key := COALESCE(_reference, _product_id || ':' || _effective_expires_at::text);

    _entitlement_status := CASE
      WHEN _purchase_state = 'grace' THEN 'grace'
      WHEN _is_trial THEN 'trial'
      ELSE 'active'
    END;

    INSERT INTO public.user_entitlements (user_id, plan, status, source, product_id, purchase_token, current_period_start, current_period_end, last_credit_allocation_period, trial_ends_at, trial_reminder_sent_at, updated_at)
    VALUES (_user_id, _plan, _entitlement_status, 'google_play', _product_id, _purchase_token, _effective_purchase_time, _effective_expires_at, _period_key, CASE WHEN _is_trial THEN _effective_expires_at ELSE NULL END, NULL, now())
    ON CONFLICT (user_id) DO UPDATE SET
      plan = EXCLUDED.plan,
      status = EXCLUDED.status,
      source = EXCLUDED.source,
      product_id = EXCLUDED.product_id,
      purchase_token = EXCLUDED.purchase_token,
      current_period_start = LEAST(COALESCE(public.user_entitlements.current_period_start, EXCLUDED.current_period_start), EXCLUDED.current_period_start),
      current_period_end = EXCLUDED.current_period_end,
      last_credit_allocation_period = EXCLUDED.last_credit_allocation_period,
      trial_ends_at = EXCLUDED.trial_ends_at,
      trial_reminder_sent_at = CASE WHEN EXCLUDED.status = 'trial' AND public.user_entitlements.status <> 'trial' THEN NULL ELSE public.user_entitlements.trial_reminder_sent_at END,
      updated_at = now();

    SELECT current_period_end INTO _effective_expires_at FROM public.user_entitlements WHERE user_id = _user_id LIMIT 1;
    UPDATE public.user_subscriptions SET plan = _plan, monthly_credits = _monthly_credits, monthly_credits_used = 0, daily_credits = _daily_credits, daily_credits_used = 0, billing_cycle_start = _effective_purchase_time, billing_cycle_end = _effective_expires_at, updated_at = now() WHERE user_id = _user_id;
    IF NOT FOUND THEN
      INSERT INTO public.user_subscriptions (user_id, plan, monthly_credits, monthly_credits_used, daily_credits, daily_credits_used, billing_cycle_start, billing_cycle_end)
      VALUES (_user_id, _plan, _monthly_credits, 0, _daily_credits, 0, _effective_purchase_time, _effective_expires_at);
    END IF;

    _monthly_to_grant := COALESCE(NULLIF(_credits, 0), _monthly_credits, 0);
    IF _monthly_to_grant > 0 THEN
      _grant := public.grant_credits(_user_id, 'subscription', 'monthly', _monthly_to_grant, 'google_play_purchase_or_renewal', _period_key,
        jsonb_build_object('productId', _product_id, 'verifiedProductId', _verified_product_id, 'orderId', _order_id, 'purchaseToken', _purchase_token, 'purchaseTime', _effective_purchase_time, 'expiryTime', _effective_expires_at, 'quantity', _safe_quantity, 'pendingVerification', _pending_verification, 'isTrial', _is_trial));
    ELSE
      _grant := jsonb_build_object('result', 'success', 'granted', 0);
    END IF;

    IF _daily_credits > 0 THEN
      _daily_grant := public.grant_credits(
        _user_id, 'subscription_daily', 'daily', _daily_credits,
        'google_play_subscription_daily_seed',
        _period_key || ':daily:' || to_char((now() AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD'),
        jsonb_build_object('productId', _product_id, 'plan', _plan, 'seeded_at', now())
      );
      UPDATE public.user_credit_balances
        SET daily_credit_date = (now() AT TIME ZONE 'Asia/Kolkata')::date,
            updated_at = now()
        WHERE user_id = _user_id;
      IF (_daily_grant->>'result') = 'success' THEN
        _daily_added := COALESCE((_daily_grant->>'granted')::integer, 0);
      END IF;
    END IF;
  ELSE
    _grant := public.grant_credits(_user_id, _credit_type, _credit_bucket, _credits, _credit_source, _reference,
      jsonb_build_object('productId', _product_id, 'verifiedProductId', _verified_product_id, 'orderId', _order_id, 'purchaseToken', _purchase_token, 'purchaseTime', _effective_purchase_time, 'quantity', _safe_quantity, 'pendingVerification', _pending_verification));
  END IF;

  IF _grant ? 'error' THEN
    UPDATE public.google_play_purchases SET purchase_state = 'credit_grant_failed', raw_response = COALESCE(raw_response, '{}'::jsonb) || jsonb_build_object('verified_product_id', _verified_product_id, 'credit_error', _grant, 'failed_at', now()), updated_at = now() WHERE purchase_token = _purchase_token;
    RETURN jsonb_build_object('success', false, 'error', _grant->>'error', 'retryable', true, 'creditsAdded', 0, 'credits_added', 0, 'dailyCreditsAdded', 0, 'monthlyCreditsAdded', 0, 'expiryDate', _effective_expires_at, 'payment_id', _purchase_token);
  END IF;

  _credits_added := CASE WHEN _grant->>'result' = 'success' THEN COALESCE((_grant->>'granted')::integer, _monthly_to_grant, _credits) ELSE 0 END;
  SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
  _balance_json := jsonb_build_object('daily', COALESCE(_balance.daily_credits, 0), 'monthly', COALESCE(_balance.monthly_credits, 0), 'topup', COALESCE(_balance.topup_credits, 0), 'bonus', COALESCE(_balance.bonus_credits, 0), 'total', COALESCE(_balance.daily_credits, 0) + COALESCE(_balance.monthly_credits, 0) + COALESCE(_balance.topup_credits, 0) + COALESCE(_balance.bonus_credits, 0));
  _subscription_active := _product_type = 'subs' AND _effective_expires_at > now();

  INSERT INTO public.purchases (user_id, product_id, purchase_token, order_id, type, amount, quantity, purchase_time, expiry_time, status, raw_response)
  VALUES (_user_id, _verified_product_id, _purchase_token, _order_id, _purchase_kind, _credits_added, _safe_quantity, _effective_purchase_time,
    CASE WHEN _product_type = 'subs' THEN _effective_expires_at ELSE NULL END,
    CASE
      WHEN _is_trial THEN 'active_trial'
      WHEN _credits_added > 0 AND _pending_verification THEN 'credited_pending_verification'
      WHEN _credits_added > 0 THEN 'credited'
      ELSE 'verified_duplicate_credit'
    END,
    _raw_response || jsonb_build_object('canonicalProductId', _product_id, 'credits_added', _credits_added, 'daily_added', _daily_added, 'quantity', _safe_quantity, 'is_trial', _is_trial, 'pendingVerification', _pending_verification))
  ON CONFLICT (purchase_token) DO NOTHING;

  UPDATE public.google_play_purchases SET purchase_state =
    CASE
      WHEN _is_trial THEN 'active_trial'
      WHEN _credits_added > 0 AND _pending_verification THEN 'credited_pending_verification'
      WHEN _credits_added > 0 THEN 'credits_granted'
      ELSE 'duplicate_verified'
    END,
    raw_response = COALESCE(raw_response, '{}'::jsonb) || jsonb_build_object('verified_product_id', _verified_product_id, 'credit_result', _grant, 'daily_credit_result', _daily_grant, 'credits_added', _credits_added, 'daily_added', _daily_added, 'processed_at', now()),
    updated_at = now()
  WHERE purchase_token = _purchase_token;
  PERFORM public.sync_legacy_credit_balance(_user_id);

  RETURN jsonb_build_object(
    'success', true,
    'status', CASE
      WHEN _is_trial THEN 'active_trial'
      WHEN _credits_added > 0 AND _pending_verification THEN 'credited_pending_verification'
      WHEN _credits_added > 0 THEN 'credits_granted'
      ELSE 'already_processed'
    END,
    'isTrial', _is_trial,
    'pendingVerification', _pending_verification,
    'pending', false,
    'fallbackCredited', _pending_verification AND _credits_added > 0,
    'alreadyProcessed', _credits_added = 0 AND NOT _is_trial,
    'duplicate', _credits_added = 0 AND NOT _is_trial,
    'creditsAdded', _credits_added,
    'credits_added', _credits_added,
    'dailyCreditsAdded', _daily_added,
    'monthlyCreditsAdded', CASE WHEN _product_type = 'subs' THEN _credits_added ELSE 0 END,
    'topupCreditsAdded', CASE WHEN _product_type = 'inapp' THEN _credits_added ELSE 0 END,
    'plan', _plan,
    'quantity', _safe_quantity,
    'subscriptionActive', _subscription_active,
    'expiryDate', CASE WHEN _product_type = 'subs' THEN _effective_expires_at ELSE NULL END,
    'balance', _balance_json,
    'payment_id', _purchase_token,
    'order_id', _order_id,
    'expires_at', _effective_expires_at
  );
END;
$function$;
CREATE OR REPLACE FUNCTION public.mark_google_play_entitlement_state(_user_id uuid, _purchase_token text, _product_id text, _plan text, _google_state text, _expiry_time timestamp with time zone, _auto_renewing boolean, _cancel_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _now timestamptz := now();
  _local_status text;
  _keep_premium boolean;
  _entitlement record;
  _still_entitled boolean;
  _newer_token_expiry timestamptz;
BEGIN
  _still_entitled := _expiry_time IS NOT NULL AND _expiry_time > _now;

  IF _google_state = 'SUBSCRIPTION_STATE_ACTIVE' THEN
    _local_status := 'active';
    _keep_premium := true;
  ELSIF _google_state = 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD' THEN
    _local_status := 'grace';
    _keep_premium := _still_entitled;
  ELSIF _google_state = 'SUBSCRIPTION_STATE_ON_HOLD' THEN
    -- BILLING FIX: on hold = payment failed; access ends immediately.
    _local_status := 'on_hold';
    _keep_premium := false;
  ELSIF _google_state = 'SUBSCRIPTION_STATE_PAUSED' THEN
    _local_status := 'paused';
    _keep_premium := _still_entitled;
  ELSIF _google_state = 'SUBSCRIPTION_STATE_CANCELED' THEN
    _local_status := 'cancelled';
    _keep_premium := _still_entitled;
  ELSIF _google_state IN ('SUBSCRIPTION_STATE_EXPIRED','SUBSCRIPTION_STATE_REVOKED') THEN
    _local_status := CASE WHEN _google_state = 'SUBSCRIPTION_STATE_REVOKED' THEN 'revoked' ELSE 'expired' END;
    _keep_premium := false;
  ELSE
    _local_status := 'on_hold';
    _keep_premium := _still_entitled;
  END IF;

  SELECT * INTO _entitlement FROM public.user_entitlements WHERE user_id = _user_id LIMIT 1;

  -- STALE-TOKEN GUARD ------------------------------------------------------
  -- If this token is not the one backing the user's current entitlement, and a
  -- newer verified purchase covers a future period, mark only this purchase row
  -- and leave the account untouched.
  IF NOT _keep_premium THEN
    SELECT MAX(g.expires_at) INTO _newer_token_expiry
    FROM public.google_play_purchases g
    WHERE g.user_id = _user_id
      AND g.product_type = 'subs'
      AND g.purchase_token IS DISTINCT FROM _purchase_token
      AND g.expires_at IS NOT NULL
      AND g.expires_at > _now;

    IF _newer_token_expiry IS NOT NULL
       OR (_entitlement.purchase_token IS NOT NULL
           AND _entitlement.purchase_token IS DISTINCT FROM _purchase_token
           AND _entitlement.current_period_end IS NOT NULL
           AND _entitlement.current_period_end > _now) THEN
      UPDATE public.google_play_purchases
      SET purchase_state = _local_status,
          updated_at = _now
      WHERE purchase_token = _purchase_token;

      RETURN jsonb_build_object(
        'kept_premium', true,
        'skipped_stale_token', true,
        'status', _local_status,
        'expiry', _expiry_time,
        'google_state', _google_state
      );
    END IF;
  END IF;
  -- ------------------------------------------------------------------------

  IF _keep_premium THEN
    IF _entitlement.id IS NULL THEN
      INSERT INTO public.user_entitlements (user_id, plan, status, source, product_id, purchase_token, current_period_end, updated_at)
      VALUES (_user_id, COALESCE(_plan, 'starter_plus'), _local_status, 'google_play', _product_id, _purchase_token, _expiry_time, _now);
    ELSE
      -- Do not let an older token drag a newer period backwards.
      IF _entitlement.current_period_end IS NOT NULL
         AND _expiry_time IS NOT NULL
         AND _expiry_time < _entitlement.current_period_end
         AND _entitlement.purchase_token IS DISTINCT FROM _purchase_token THEN
        RETURN jsonb_build_object('kept_premium', true, 'skipped_stale_token', true, 'status', _entitlement.status, 'google_state', _google_state);
      END IF;

      UPDATE public.user_entitlements
      SET plan = COALESCE(_plan, plan),
          status = _local_status,
          source = 'google_play',
          product_id = COALESCE(_product_id, product_id),
          purchase_token = COALESCE(_purchase_token, purchase_token),
          current_period_end = CASE
            WHEN _expiry_time IS NOT NULL AND (purchase_token IS NULL OR purchase_token = _purchase_token) THEN _expiry_time
            ELSE GREATEST(COALESCE(_expiry_time, current_period_end), COALESCE(current_period_end, _expiry_time)) END,
          updated_at = _now
      WHERE id = _entitlement.id;
    END IF;

    UPDATE public.user_subscriptions
    SET billing_cycle_end = CASE
          WHEN _expiry_time IS NOT NULL AND (_entitlement.id IS NULL OR _entitlement.purchase_token IS NULL OR _entitlement.purchase_token = _purchase_token) THEN _expiry_time
          ELSE GREATEST(COALESCE(_expiry_time, billing_cycle_end), COALESCE(billing_cycle_end, _expiry_time)) END,
        subscription_cancel_at_cycle_end = CASE WHEN _google_state = 'SUBSCRIPTION_STATE_CANCELED' THEN true ELSE subscription_cancel_at_cycle_end END,
        updated_at = _now
    WHERE user_id = _user_id;

    RETURN jsonb_build_object('kept_premium', true, 'status', _local_status, 'expiry', _expiry_time, 'google_state', _google_state);
  END IF;

  PERFORM set_config('app.system_downgrade', 'on', true);

  UPDATE public.user_entitlements
  SET plan = 'starter', status = _local_status, source = 'free', current_period_end = _expiry_time, updated_at = _now
  WHERE user_id = _user_id;

  UPDATE public.user_subscriptions
  SET plan = 'starter', monthly_credits = 0, monthly_credits_used = 0, daily_credits = 0, daily_credits_used = 0,
      billing_cycle_end = COALESCE(_expiry_time, billing_cycle_end), subscription_cancel_at_cycle_end = false, updated_at = _now
  WHERE user_id = _user_id;

  UPDATE public.user_credit_balances
  SET daily_credits = 0, monthly_credits = 0, daily_credit_date = (now() AT TIME ZONE 'Asia/Kolkata')::date, updated_at = _now
  WHERE user_id = _user_id;

  UPDATE public.google_play_purchases
  SET purchase_state = _local_status, updated_at = _now
  WHERE purchase_token = _purchase_token;

  PERFORM set_config('app.system_downgrade', 'off', true);

  RETURN jsonb_build_object('kept_premium', false, 'status', _local_status, 'expiry', _expiry_time, 'google_state', _google_state, 'downgraded', true);
END;
$function$;
CREATE OR REPLACE FUNCTION public.ensure_credit_balance(_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  _month_key text;
  _sub record; _plan_monthly int; _plan_daily int; _daily_plan text;
  _prev_key text; _prev_credits int;
  _cycle_start timestamptz; _cycle_end timestamptz;
  _ent_start timestamptz; _ent_end timestamptz;
  _ent_source text; _store_end timestamptz;
BEGIN
  INSERT INTO public.user_credit_balances (user_id, bonus_credits, bonus_expires_at, daily_credits, daily_credit_date)
  VALUES (_user_id, 10, now()+interval '30 days', 0, _today)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT plan, billing_cycle_start, billing_cycle_end, monthly_credits, monthly_credits_used
    INTO _sub FROM public.user_subscriptions WHERE user_id=_user_id LIMIT 1;

  _daily_plan := public.effective_paid_plan(_user_id);
  _plan_daily := CASE _daily_plan
    WHEN 'starter_plus' THEN 5 WHEN 'trader' THEN 5 WHEN 'pro' THEN 5 ELSE 0 END;

  UPDATE public.user_credit_balances
     SET daily_credits=_plan_daily, daily_credit_date=_today, updated_at=now()
   WHERE user_id=_user_id
     AND (daily_credit_date IS DISTINCT FROM _today OR daily_credits > _plan_daily);

  _plan_monthly := CASE _daily_plan
    WHEN 'starter_plus' THEN 20 WHEN 'trader' THEN 100 WHEN 'pro' THEN 250 ELSE 0 END;

  SELECT e.current_period_start, e.current_period_end, e.source
    INTO _ent_start, _ent_end, _ent_source
    FROM public.user_entitlements e
   WHERE e.user_id = _user_id AND e.status = 'active'
   ORDER BY e.updated_at DESC LIMIT 1;

  _cycle_start := _sub.billing_cycle_start;
  _cycle_end := _sub.billing_cycle_end;

  -- Fall back to the active access period when the stored subscription cycle is
  -- missing or has already lapsed (admin grants, extensions, provider lag).
  IF _cycle_start IS NULL OR (_cycle_end IS NOT NULL AND _cycle_end <= now()) THEN
    IF _ent_start IS NOT NULL AND (_ent_end IS NULL OR _ent_end > now()) THEN
      _cycle_start := _ent_start;
      _cycle_end := _ent_end;
    END IF;
  END IF;

  -- BILLING FIX: for Google Play the stored date alone is not proof of renewal.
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
     AND _cycle_start IS NOT NULL
     AND _cycle_start <= now()
     AND (_cycle_end IS NULL OR _cycle_end > now()) THEN

    _month_key := public.cycle_period_key(_cycle_start);

    SELECT monthly_period_key, monthly_credits
      INTO _prev_key, _prev_credits
      FROM public.user_credit_balances WHERE user_id=_user_id;

    IF _prev_key IS NULL OR _month_key > _prev_key THEN
      UPDATE public.user_credit_balances
         SET monthly_credits=_plan_monthly, monthly_period_key=_month_key, updated_at=now()
       WHERE user_id=_user_id;

      PERFORM set_config('app.system_downgrade','on', true);
      UPDATE public.user_subscriptions
         SET monthly_credits=_plan_monthly, monthly_credits_used=0, updated_at=now()
       WHERE user_id=_user_id;
      PERFORM set_config('app.system_downgrade','off', true);

      INSERT INTO public.credit_refill_audit(
        user_id, plan, previous_month_key, new_month_key,
        monthly_credits_before, monthly_credits_after, reason,
        billing_cycle_start, billing_cycle_end)
      VALUES (
        _user_id, _daily_plan, _prev_key, _month_key,
        _prev_credits, _plan_monthly,
        CASE
          WHEN _prev_key IS NULL THEN 'initial_grant'
          WHEN split_part(_prev_key, '#', 1) = split_part(_month_key, '#', 1) THEN 'anniversary_rollover'
          ELSE 'verified_renewal'
        END,
        _cycle_start, _cycle_end);
    ELSIF _prev_key IS DISTINCT FROM _month_key THEN
      UPDATE public.user_credit_balances
         SET monthly_period_key=_month_key, updated_at=now()
       WHERE user_id=_user_id;
    END IF;
  END IF;
END;
$function$;
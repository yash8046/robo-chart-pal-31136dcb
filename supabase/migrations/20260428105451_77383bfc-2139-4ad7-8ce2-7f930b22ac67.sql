CREATE OR REPLACE FUNCTION public.process_google_play_payment(
  _user_id uuid,
  _product_id text,
  _verified_product_id text,
  _product_type text,
  _purchase_token text,
  _order_id text,
  _purchase_state text,
  _acknowledged boolean,
  _consumed boolean,
  _expires_at timestamp with time zone,
  _credits integer,
  _plan text DEFAULT NULL::text,
  _monthly_credits integer DEFAULT NULL::integer,
  _daily_credits integer DEFAULT NULL::integer,
  _credit_type text DEFAULT 'topup'::text,
  _credit_bucket text DEFAULT 'topup'::text,
  _credit_source text DEFAULT 'google_play_topup'::text,
  _credit_reference_id text DEFAULT NULL::text,
  _raw_response jsonb DEFAULT '{}'::jsonb,
  _purchase_time timestamp with time zone DEFAULT now()
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _existing public.google_play_purchases%ROWTYPE;
  _existing_purchase public.purchases%ROWTYPE;
  _grant jsonb;
  _purchase_kind text := CASE WHEN _product_type = 'subs' THEN 'subscription' ELSE 'one_time' END;
  _effective_purchase_time timestamptz := COALESCE(_purchase_time, now());
  _existing_period_end timestamptz;
  _effective_expires_at timestamptz := CASE WHEN _product_type = 'subs' THEN COALESCE(_expires_at, COALESCE(_purchase_time, now()) + interval '1 month') ELSE _expires_at END;
  _reference text := COALESCE(_credit_reference_id, _purchase_token);
  _period_key text;
  _balance public.user_credit_balances%ROWTYPE;
  _balance_json jsonb := '{}'::jsonb;
  _credits_added integer := 0;
  _subscription_active boolean := false;
  _pending_verification boolean := COALESCE((_raw_response->>'pendingVerification')::boolean, false);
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

  IF COALESCE(_credits, 0) <= 0 THEN
    RETURN jsonb_build_object('success', false, 'alreadyProcessed', false, 'creditsAdded', 0, 'credits_added', 0, 'subscriptionActive', false, 'expiryDate', null, 'error', 'invalid_credit_amount');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('google_play_payment:' || _purchase_token));
  PERFORM public.ensure_credit_balance(_user_id);

  SELECT * INTO _existing_purchase
  FROM public.purchases
  WHERE purchase_token = _purchase_token
  FOR UPDATE;

  IF FOUND THEN
    SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
    _balance_json := jsonb_build_object(
      'daily', COALESCE(_balance.daily_credits, 0),
      'monthly', COALESCE(_balance.monthly_credits, 0),
      'topup', COALESCE(_balance.topup_credits, 0),
      'bonus', COALESCE(_balance.bonus_credits, 0),
      'total', COALESCE(_balance.daily_credits, 0) + COALESCE(_balance.monthly_credits, 0) + COALESCE(_balance.topup_credits, 0) + COALESCE(_balance.bonus_credits, 0)
    );

    RETURN jsonb_build_object(
      'success', true,
      'status', 'already_processed',
      'alreadyProcessed', true,
      'duplicate', true,
      'creditsAdded', 0,
      'credits_added', 0,
      'subscriptionActive', _existing_purchase.type = 'subscription' AND (_existing_purchase.expiry_time IS NULL OR _existing_purchase.expiry_time > now()),
      'expiryDate', _existing_purchase.expiry_time,
      'balance', _balance_json,
      'payment_id', _purchase_token,
      'order_id', COALESCE(_order_id, _existing_purchase.order_id)
    );
  END IF;

  SELECT * INTO _existing
  FROM public.google_play_purchases
  WHERE purchase_token = _purchase_token
  FOR UPDATE;

  IF FOUND AND _existing.purchase_state IN ('credits_granted', 'duplicate_verified', 'credited_pending_verification') THEN
    SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
    _balance_json := jsonb_build_object(
      'daily', COALESCE(_balance.daily_credits, 0),
      'monthly', COALESCE(_balance.monthly_credits, 0),
      'topup', COALESCE(_balance.topup_credits, 0),
      'bonus', COALESCE(_balance.bonus_credits, 0),
      'total', COALESCE(_balance.daily_credits, 0) + COALESCE(_balance.monthly_credits, 0) + COALESCE(_balance.topup_credits, 0) + COALESCE(_balance.bonus_credits, 0)
    );

    RETURN jsonb_build_object(
      'success', true,
      'status', _existing.purchase_state,
      'alreadyProcessed', true,
      'duplicate', true,
      'pendingVerification', _existing.purchase_state = 'credited_pending_verification',
      'fallbackCredited', _existing.purchase_state = 'credited_pending_verification',
      'creditsAdded', 0,
      'credits_added', 0,
      'subscriptionActive', _existing.product_type = 'subs' AND (_existing.expires_at IS NULL OR _existing.expires_at > now()),
      'expiryDate', _existing.expires_at,
      'balance', _balance_json,
      'payment_id', _purchase_token,
      'order_id', COALESCE(_order_id, _existing.order_id)
    );
  END IF;

  INSERT INTO public.google_play_purchases (
    user_id, product_id, product_type, purchase_token, order_id, purchase_state,
    acknowledged, consumed, verified_at, expires_at, raw_response, updated_at
  ) VALUES (
    _user_id, _product_id, _product_type, _purchase_token, _order_id,
    CASE WHEN _pending_verification THEN 'pending_verification' ELSE 'verified_pending_credit' END,
    _acknowledged, _consumed, CASE WHEN _pending_verification THEN NULL ELSE now() END, _effective_expires_at,
    _raw_response || jsonb_build_object('verified_product_id', _verified_product_id, 'processing_started_at', now()),
    now()
  )
  ON CONFLICT (purchase_token) DO UPDATE SET
    product_id = EXCLUDED.product_id,
    product_type = EXCLUDED.product_type,
    order_id = COALESCE(EXCLUDED.order_id, public.google_play_purchases.order_id),
    purchase_state = CASE
      WHEN public.google_play_purchases.purchase_state IN ('credits_granted', 'duplicate_verified', 'credited_pending_verification') THEN public.google_play_purchases.purchase_state
      WHEN _pending_verification THEN 'pending_verification'
      ELSE 'verified_pending_credit'
    END,
    acknowledged = EXCLUDED.acknowledged,
    consumed = EXCLUDED.consumed,
    verified_at = CASE WHEN _pending_verification THEN public.google_play_purchases.verified_at ELSE now() END,
    expires_at = EXCLUDED.expires_at,
    raw_response = COALESCE(public.google_play_purchases.raw_response, '{}'::jsonb) || EXCLUDED.raw_response,
    updated_at = now();

  IF _pending_verification THEN
    IF _product_type = 'subs' THEN
      IF _plan IS NULL OR _monthly_credits IS NULL OR _daily_credits IS NULL THEN
        UPDATE public.google_play_purchases
        SET purchase_state = 'processing_error',
            raw_response = COALESCE(raw_response, '{}'::jsonb) || jsonb_build_object('error', 'subscription_plan_details_missing', 'failed_at', now()),
            updated_at = now()
        WHERE purchase_token = _purchase_token;
        RETURN jsonb_build_object('success', false, 'alreadyProcessed', false, 'creditsAdded', 0, 'credits_added', 0, 'subscriptionActive', false, 'expiryDate', null, 'error', 'subscription_plan_details_missing', 'retryable', true);
      END IF;

      SELECT current_period_end INTO _existing_period_end
      FROM public.user_entitlements
      WHERE user_id = _user_id AND status IN ('active', 'grace')
      LIMIT 1;

      IF _existing_period_end IS NOT NULL AND _existing_period_end > _effective_purchase_time THEN
        _effective_expires_at := GREATEST(_effective_expires_at, _existing_period_end + interval '1 month');
      END IF;

      _period_key := COALESCE(_reference, _product_id || ':' || _effective_expires_at::text);

      INSERT INTO public.user_entitlements (
        user_id, plan, status, source, product_id, purchase_token,
        current_period_start, current_period_end, last_credit_allocation_period, updated_at
      ) VALUES (
        _user_id, _plan, CASE WHEN _purchase_state = 'grace' THEN 'grace' ELSE 'active' END, 'google_play',
        _product_id, _purchase_token, _effective_purchase_time, _effective_expires_at, _period_key, now()
      )
      ON CONFLICT (user_id) DO UPDATE SET
        plan = EXCLUDED.plan,
        status = EXCLUDED.status,
        source = EXCLUDED.source,
        product_id = EXCLUDED.product_id,
        purchase_token = EXCLUDED.purchase_token,
        current_period_start = LEAST(COALESCE(public.user_entitlements.current_period_start, EXCLUDED.current_period_start), EXCLUDED.current_period_start),
        current_period_end = GREATEST(COALESCE(public.user_entitlements.current_period_end, EXCLUDED.current_period_end), EXCLUDED.current_period_end),
        last_credit_allocation_period = EXCLUDED.last_credit_allocation_period,
        updated_at = now();

      SELECT current_period_end INTO _effective_expires_at FROM public.user_entitlements WHERE user_id = _user_id LIMIT 1;

      UPDATE public.user_subscriptions
      SET plan = _plan,
          monthly_credits = _monthly_credits,
          monthly_credits_used = 0,
          daily_credits = _daily_credits,
          daily_credits_used = 0,
          billing_cycle_start = _effective_purchase_time,
          billing_cycle_end = _effective_expires_at,
          updated_at = now()
      WHERE user_id = _user_id;

      IF NOT FOUND THEN
        INSERT INTO public.user_subscriptions (
          user_id, plan, monthly_credits, monthly_credits_used, daily_credits, daily_credits_used,
          billing_cycle_start, billing_cycle_end
        ) VALUES (
          _user_id, _plan, _monthly_credits, 0, _daily_credits, 0, _effective_purchase_time, _effective_expires_at
        );
      END IF;

      _grant := public.grant_credits(
        _user_id, 'subscription', 'monthly', _credits, 'google_play_purchase_or_renewal',
        _period_key, jsonb_build_object('productId', _product_id, 'verifiedProductId', _verified_product_id, 'orderId', _order_id, 'purchaseToken', _purchase_token, 'purchaseTime', _effective_purchase_time, 'expiryTime', _effective_expires_at, 'pendingVerification', true)
      );
    ELSE
      _grant := public.grant_credits(
        _user_id,
        _credit_type,
        _credit_bucket,
        _credits,
        _credit_source,
        _reference,
        jsonb_build_object('productId', _product_id, 'verifiedProductId', _verified_product_id, 'orderId', _order_id, 'purchaseToken', _purchase_token, 'purchaseTime', _effective_purchase_time, 'pendingVerification', true)
      );
    END IF;

    IF _grant ? 'error' THEN
      UPDATE public.google_play_purchases
      SET purchase_state = 'credit_grant_failed',
          raw_response = COALESCE(raw_response, '{}'::jsonb) || jsonb_build_object('verified_product_id', _verified_product_id, 'credit_error', _grant, 'failed_at', now()),
          updated_at = now()
      WHERE purchase_token = _purchase_token;
      RETURN jsonb_build_object('success', false, 'alreadyProcessed', false, 'creditsAdded', 0, 'credits_added', 0, 'subscriptionActive', false, 'expiryDate', _effective_expires_at, 'error', _grant->>'error', 'retryable', true, 'payment_id', _purchase_token);
    END IF;

    _credits_added := CASE WHEN _grant->>'result' = 'success' THEN _credits ELSE 0 END;
    _balance_json := COALESCE(_grant->'balance', '{}'::jsonb);
    _subscription_active := _product_type = 'subs' AND _effective_expires_at > now();

    INSERT INTO public.purchases (
      user_id, product_id, purchase_token, order_id, type, amount,
      purchase_time, expiry_time, status, raw_response
    ) VALUES (
      _user_id, _verified_product_id, _purchase_token, _order_id, _purchase_kind, _credits,
      _effective_purchase_time, CASE WHEN _product_type = 'subs' THEN _effective_expires_at ELSE NULL END,
      CASE WHEN _credits_added > 0 THEN 'credited_pending_verification' ELSE 'verified_duplicate_credit' END,
      _raw_response || jsonb_build_object('canonicalProductId', _product_id, 'credits_added', _credits_added, 'pendingVerification', true)
    )
    ON CONFLICT (purchase_token) DO NOTHING;

    UPDATE public.google_play_purchases
    SET purchase_state = CASE WHEN _credits_added > 0 THEN 'credited_pending_verification' ELSE 'duplicate_verified' END,
        raw_response = COALESCE(raw_response, '{}'::jsonb) || jsonb_build_object(
          'verified_product_id', _verified_product_id,
          'credit_result', _grant,
          'credits_added', _credits_added,
          'fallback_credited', _credits_added > 0,
          'processed_at', now()
        ),
        updated_at = now()
    WHERE purchase_token = _purchase_token;

    PERFORM public.sync_legacy_credit_balance(_user_id);

    RETURN jsonb_build_object(
      'success', true,
      'status', CASE WHEN _credits_added > 0 THEN 'credited_pending_verification' ELSE 'already_processed' END,
      'pendingVerification', true,
      'pending', false,
      'fallbackCredited', _credits_added > 0,
      'alreadyProcessed', _credits_added = 0,
      'duplicate', _credits_added = 0,
      'creditsAdded', _credits_added,
      'credits_added', _credits_added,
      'subscriptionActive', _subscription_active,
      'expiryDate', CASE WHEN _product_type = 'subs' THEN _effective_expires_at ELSE NULL END,
      'balance', _balance_json,
      'payment_id', _purchase_token,
      'order_id', _order_id,
      'expires_at', _effective_expires_at
    );
  END IF;

  IF _product_type = 'subs' THEN
    IF _plan IS NULL OR _monthly_credits IS NULL OR _daily_credits IS NULL THEN
      UPDATE public.google_play_purchases
      SET purchase_state = 'processing_error',
          raw_response = COALESCE(raw_response, '{}'::jsonb) || jsonb_build_object('error', 'subscription_plan_details_missing', 'failed_at', now()),
          updated_at = now()
      WHERE purchase_token = _purchase_token;
      RETURN jsonb_build_object('success', false, 'alreadyProcessed', false, 'creditsAdded', 0, 'credits_added', 0, 'subscriptionActive', false, 'expiryDate', null, 'error', 'subscription_plan_details_missing', 'retryable', true);
    END IF;

    SELECT current_period_end INTO _existing_period_end
    FROM public.user_entitlements
    WHERE user_id = _user_id AND status IN ('active', 'grace')
    LIMIT 1;

    IF _existing_period_end IS NOT NULL AND _existing_period_end > _effective_purchase_time THEN
      _effective_expires_at := GREATEST(_effective_expires_at, _existing_period_end + interval '1 month');
    END IF;

    _period_key := COALESCE(_reference, _product_id || ':' || _effective_expires_at::text);

    INSERT INTO public.user_entitlements (
      user_id, plan, status, source, product_id, purchase_token,
      current_period_start, current_period_end, last_credit_allocation_period, updated_at
    ) VALUES (
      _user_id, _plan, CASE WHEN _purchase_state = 'grace' THEN 'grace' ELSE 'active' END, 'google_play',
      _product_id, _purchase_token, _effective_purchase_time, _effective_expires_at, _period_key, now()
    )
    ON CONFLICT (user_id) DO UPDATE SET
      plan = EXCLUDED.plan,
      status = EXCLUDED.status,
      source = EXCLUDED.source,
      product_id = EXCLUDED.product_id,
      purchase_token = EXCLUDED.purchase_token,
      current_period_start = LEAST(COALESCE(public.user_entitlements.current_period_start, EXCLUDED.current_period_start), EXCLUDED.current_period_start),
      current_period_end = GREATEST(COALESCE(public.user_entitlements.current_period_end, EXCLUDED.current_period_end), EXCLUDED.current_period_end),
      last_credit_allocation_period = EXCLUDED.last_credit_allocation_period,
      updated_at = now();

    SELECT current_period_end INTO _effective_expires_at FROM public.user_entitlements WHERE user_id = _user_id LIMIT 1;

    UPDATE public.user_subscriptions
    SET plan = _plan,
        monthly_credits = _monthly_credits,
        monthly_credits_used = 0,
        daily_credits = _daily_credits,
        daily_credits_used = 0,
        billing_cycle_start = _effective_purchase_time,
        billing_cycle_end = _effective_expires_at,
        updated_at = now()
    WHERE user_id = _user_id;

    IF NOT FOUND THEN
      INSERT INTO public.user_subscriptions (
        user_id, plan, monthly_credits, monthly_credits_used, daily_credits, daily_credits_used,
        billing_cycle_start, billing_cycle_end
      ) VALUES (
        _user_id, _plan, _monthly_credits, 0, _daily_credits, 0, _effective_purchase_time, _effective_expires_at
      );
    END IF;

    _grant := public.grant_credits(
      _user_id, 'subscription', 'monthly', _credits, 'google_play_purchase_or_renewal',
      _period_key, jsonb_build_object('productId', _product_id, 'verifiedProductId', _verified_product_id, 'orderId', _order_id, 'purchaseToken', _purchase_token, 'purchaseTime', _effective_purchase_time, 'expiryTime', _effective_expires_at)
    );
  ELSE
    _grant := public.grant_credits(
      _user_id, _credit_type, _credit_bucket, _credits, _credit_source, _reference,
      jsonb_build_object('productId', _product_id, 'verifiedProductId', _verified_product_id, 'orderId', _order_id, 'purchaseToken', _purchase_token, 'purchaseTime', _effective_purchase_time)
    );
  END IF;

  IF _grant ? 'error' THEN
    UPDATE public.google_play_purchases
    SET purchase_state = 'credit_grant_failed',
        raw_response = COALESCE(raw_response, '{}'::jsonb) || jsonb_build_object('verified_product_id', _verified_product_id, 'credit_error', _grant, 'failed_at', now()),
        updated_at = now()
    WHERE purchase_token = _purchase_token;
    RETURN jsonb_build_object('success', false, 'alreadyProcessed', false, 'creditsAdded', 0, 'credits_added', 0, 'subscriptionActive', false, 'expiryDate', _effective_expires_at, 'error', _grant->>'error', 'retryable', true, 'payment_id', _purchase_token);
  END IF;

  _credits_added := CASE WHEN _grant->>'result' = 'success' THEN _credits ELSE 0 END;
  _balance_json := COALESCE(_grant->'balance', '{}'::jsonb);
  _subscription_active := _product_type = 'subs' AND _effective_expires_at > now();

  INSERT INTO public.purchases (
    user_id, product_id, purchase_token, order_id, type, amount,
    purchase_time, expiry_time, status, raw_response
  ) VALUES (
    _user_id, _verified_product_id, _purchase_token, _order_id, _purchase_kind, _credits,
    _effective_purchase_time, CASE WHEN _product_type = 'subs' THEN _effective_expires_at ELSE NULL END,
    CASE WHEN _credits_added > 0 THEN 'credited' ELSE 'verified_duplicate_credit' END,
    _raw_response || jsonb_build_object('canonicalProductId', _product_id, 'credits_added', _credits_added)
  )
  ON CONFLICT (purchase_token) DO NOTHING;

  UPDATE public.google_play_purchases
  SET purchase_state = CASE WHEN _credits_added > 0 THEN 'credits_granted' ELSE 'duplicate_verified' END,
      raw_response = COALESCE(raw_response, '{}'::jsonb) || jsonb_build_object(
        'verified_product_id', _verified_product_id,
        'credit_result', _grant,
        'credits_added', _credits_added,
        'processed_at', now()
      ),
      updated_at = now()
  WHERE purchase_token = _purchase_token;

  PERFORM public.sync_legacy_credit_balance(_user_id);

  RETURN jsonb_build_object(
    'success', true,
    'status', CASE WHEN _credits_added > 0 THEN 'credits_granted' ELSE 'already_processed' END,
    'alreadyProcessed', _credits_added = 0,
    'duplicate', _credits_added = 0,
    'creditsAdded', _credits_added,
    'credits_added', _credits_added,
    'subscriptionActive', _subscription_active,
    'expiryDate', CASE WHEN _product_type = 'subs' THEN _effective_expires_at ELSE NULL END,
    'balance', _balance_json,
    'payment_id', _purchase_token,
    'order_id', _order_id,
    'expires_at', _effective_expires_at
  );
END;
$function$;
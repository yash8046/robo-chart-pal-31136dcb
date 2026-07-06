
-- 1. Expand user_entitlements status enum + trial columns
ALTER TABLE public.user_entitlements DROP CONSTRAINT IF EXISTS user_entitlements_status_check;
ALTER TABLE public.user_entitlements ADD CONSTRAINT user_entitlements_status_check
  CHECK (status = ANY (ARRAY['active','expired','cancelled','grace','trial','on_hold','paused','revoked']));

ALTER TABLE public.user_entitlements ADD COLUMN IF NOT EXISTS trial_ends_at timestamptz;
ALTER TABLE public.user_entitlements ADD COLUMN IF NOT EXISTS trial_reminder_sent_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_user_entitlements_trial_reminder
  ON public.user_entitlements (trial_ends_at)
  WHERE status = 'trial' AND trial_reminder_sent_at IS NULL;

-- 2. google_play_purchases finalize columns
ALTER TABLE public.google_play_purchases ADD COLUMN IF NOT EXISTS consumed_at timestamptz;
ALTER TABLE public.google_play_purchases ADD COLUMN IF NOT EXISTS finalized_at timestamptz;

-- 3. Rewrite process_google_play_payment so trial subs (credits=0) still activate the entitlement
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
  _subscription_active boolean := false;
  _pending_verification boolean := COALESCE((_raw_response->>'pendingVerification')::boolean, false);
  _is_trial boolean := (_product_type = 'subs' AND COALESCE(_credits, 0) = 0);
  _entitlement_status text;
  _new_purchase_state text;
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

  -- Guard: allow zero credits ONLY for subscription trials. In-app top-ups must always carry credits.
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
    RETURN jsonb_build_object('success', true, 'status', 'already_processed', 'alreadyProcessed', true, 'duplicate', true, 'creditsAdded', 0, 'credits_added', 0, 'quantity', COALESCE(_existing_purchase.quantity, 1), 'subscriptionActive', _existing_purchase.type = 'subscription' AND (_existing_purchase.expiry_time IS NULL OR _existing_purchase.expiry_time > now()), 'expiryDate', _existing_purchase.expiry_time, 'balance', _balance_json, 'payment_id', _purchase_token, 'order_id', COALESCE(_order_id, _existing_purchase.order_id));
  END IF;

  SELECT * INTO _existing FROM public.google_play_purchases WHERE purchase_token = _purchase_token FOR UPDATE;
  IF FOUND AND _existing.purchase_state IN ('credits_granted', 'duplicate_verified', 'credited_pending_verification', 'active_trial') THEN
    SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
    _balance_json := jsonb_build_object('daily', COALESCE(_balance.daily_credits, 0), 'monthly', COALESCE(_balance.monthly_credits, 0), 'topup', COALESCE(_balance.topup_credits, 0), 'bonus', COALESCE(_balance.bonus_credits, 0), 'total', COALESCE(_balance.daily_credits, 0) + COALESCE(_balance.monthly_credits, 0) + COALESCE(_balance.topup_credits, 0) + COALESCE(_balance.bonus_credits, 0));
    RETURN jsonb_build_object('success', true, 'status', _existing.purchase_state, 'alreadyProcessed', true, 'duplicate', true, 'pendingVerification', _existing.purchase_state = 'credited_pending_verification', 'fallbackCredited', _existing.purchase_state = 'credited_pending_verification', 'creditsAdded', 0, 'credits_added', 0, 'quantity', COALESCE(_existing.quantity, 1), 'subscriptionActive', _existing.product_type = 'subs' AND (_existing.expires_at IS NULL OR _existing.expires_at > now()), 'expiryDate', _existing.expires_at, 'balance', _balance_json, 'payment_id', _purchase_token, 'order_id', COALESCE(_order_id, _existing.order_id));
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

    SELECT current_period_end INTO _existing_period_end FROM public.user_entitlements WHERE user_id = _user_id AND status IN ('active', 'grace', 'trial') LIMIT 1;
    IF _existing_period_end IS NOT NULL AND _existing_period_end > _effective_purchase_time THEN
      _effective_expires_at := GREATEST(_effective_expires_at, _existing_period_end + interval '1 month');
    END IF;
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
      current_period_end = GREATEST(COALESCE(public.user_entitlements.current_period_end, EXCLUDED.current_period_end), EXCLUDED.current_period_end),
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

    IF _is_trial THEN
      -- Skip credit grant during free trial; entitlement is enough to unlock premium UI.
      _grant := jsonb_build_object('result', 'trial_no_credits');
    ELSE
      _grant := public.grant_credits(_user_id, 'subscription', 'monthly', _credits, 'google_play_purchase_or_renewal', _period_key,
        jsonb_build_object('productId', _product_id, 'verifiedProductId', _verified_product_id, 'orderId', _order_id, 'purchaseToken', _purchase_token, 'purchaseTime', _effective_purchase_time, 'expiryTime', _effective_expires_at, 'quantity', _safe_quantity, 'pendingVerification', _pending_verification));
    END IF;
  ELSE
    _grant := public.grant_credits(_user_id, _credit_type, _credit_bucket, _credits, _credit_source, _reference,
      jsonb_build_object('productId', _product_id, 'verifiedProductId', _verified_product_id, 'orderId', _order_id, 'purchaseToken', _purchase_token, 'purchaseTime', _effective_purchase_time, 'quantity', _safe_quantity, 'pendingVerification', _pending_verification));
  END IF;

  IF _grant ? 'error' THEN
    UPDATE public.google_play_purchases SET purchase_state = 'credit_grant_failed', raw_response = COALESCE(raw_response, '{}'::jsonb) || jsonb_build_object('verified_product_id', _verified_product_id, 'credit_error', _grant, 'failed_at', now()), updated_at = now() WHERE purchase_token = _purchase_token;
    RETURN jsonb_build_object('success', false, 'error', _grant->>'error', 'retryable', true, 'creditsAdded', 0, 'credits_added', 0, 'expiryDate', _effective_expires_at, 'payment_id', _purchase_token);
  END IF;

  _credits_added := CASE WHEN _grant->>'result' = 'success' THEN _credits ELSE 0 END;
  _balance_json := COALESCE(_grant->'balance', '{}'::jsonb);
  _subscription_active := _product_type = 'subs' AND _effective_expires_at > now();

  INSERT INTO public.purchases (user_id, product_id, purchase_token, order_id, type, amount, quantity, purchase_time, expiry_time, status, raw_response)
  VALUES (_user_id, _verified_product_id, _purchase_token, _order_id, _purchase_kind, _credits, _safe_quantity, _effective_purchase_time,
    CASE WHEN _product_type = 'subs' THEN _effective_expires_at ELSE NULL END,
    CASE
      WHEN _is_trial THEN 'active_trial'
      WHEN _credits_added > 0 AND _pending_verification THEN 'credited_pending_verification'
      WHEN _credits_added > 0 THEN 'credited'
      ELSE 'verified_duplicate_credit'
    END,
    _raw_response || jsonb_build_object('canonicalProductId', _product_id, 'credits_added', _credits_added, 'quantity', _safe_quantity, 'is_trial', _is_trial, 'pendingVerification', _pending_verification))
  ON CONFLICT (purchase_token) DO NOTHING;

  UPDATE public.google_play_purchases SET purchase_state =
    CASE
      WHEN _is_trial THEN 'active_trial'
      WHEN _credits_added > 0 AND _pending_verification THEN 'credited_pending_verification'
      WHEN _credits_added > 0 THEN 'credits_granted'
      ELSE 'duplicate_verified'
    END,
    raw_response = COALESCE(raw_response, '{}'::jsonb) || jsonb_build_object('verified_product_id', _verified_product_id, 'credit_result', _grant, 'credits_added', _credits_added, 'processed_at', now()),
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

-- 4. Finalize writeback RPC (called after client-side consumeAsync succeeds)
CREATE OR REPLACE FUNCTION public.finalize_google_play_purchase(
  _user_id uuid,
  _purchase_token text,
  _consumed boolean DEFAULT true,
  _acknowledged boolean DEFAULT true
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _row public.google_play_purchases%ROWTYPE;
BEGIN
  IF auth.role() NOT IN ('service_role', 'authenticated') THEN
    RETURN jsonb_build_object('success', false, 'error', 'forbidden');
  END IF;
  IF _purchase_token IS NULL OR length(trim(_purchase_token)) = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_token');
  END IF;

  SELECT * INTO _row FROM public.google_play_purchases WHERE purchase_token = _purchase_token FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_found');
  END IF;
  IF _row.user_id <> _user_id AND auth.role() <> 'service_role' THEN
    RETURN jsonb_build_object('success', false, 'error', 'ownership_mismatch');
  END IF;

  UPDATE public.google_play_purchases SET
    consumed = COALESCE(_consumed, consumed),
    acknowledged = COALESCE(_acknowledged, acknowledged),
    consumed_at = CASE WHEN _consumed AND consumed_at IS NULL THEN now() ELSE consumed_at END,
    finalized_at = now(),
    updated_at = now()
  WHERE purchase_token = _purchase_token;

  RETURN jsonb_build_object('success', true, 'purchase_token', _purchase_token, 'consumed', _consumed, 'acknowledged', _acknowledged);
END;
$$;

GRANT EXECUTE ON FUNCTION public.finalize_google_play_purchase(uuid, text, boolean, boolean) TO authenticated, service_role;

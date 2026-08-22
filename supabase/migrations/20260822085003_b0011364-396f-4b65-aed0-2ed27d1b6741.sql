
CREATE TABLE IF NOT EXISTS public.apple_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  transaction_id text NOT NULL UNIQUE,
  original_transaction_id text,
  product_id text NOT NULL,
  product_type text NOT NULL CHECK (product_type IN ('subs','inapp')),
  environment text,
  purchase_state text NOT NULL DEFAULT 'received',
  purchase_time timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  credits_added integer NOT NULL DEFAULT 0,
  raw_response jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS apple_purchases_user_idx ON public.apple_purchases(user_id);
CREATE INDEX IF NOT EXISTS apple_purchases_original_idx ON public.apple_purchases(original_transaction_id);

GRANT SELECT ON public.apple_purchases TO authenticated;
GRANT ALL ON public.apple_purchases TO service_role;
ALTER TABLE public.apple_purchases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users view own apple purchases" ON public.apple_purchases;
CREATE POLICY "Users view own apple purchases" ON public.apple_purchases
  FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE TABLE IF NOT EXISTS public.apple_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  original_transaction_id text NOT NULL UNIQUE,
  product_id text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  environment text,
  auto_renew boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  last_transaction_id text,
  raw_response jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS apple_subscriptions_user_idx ON public.apple_subscriptions(user_id);

GRANT SELECT ON public.apple_subscriptions TO authenticated;
GRANT ALL ON public.apple_subscriptions TO service_role;
ALTER TABLE public.apple_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users view own apple subscriptions" ON public.apple_subscriptions;
CREATE POLICY "Users view own apple subscriptions" ON public.apple_subscriptions
  FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.process_apple_payment(
  _user_id uuid,
  _product_id text,
  _product_type text,
  _transaction_id text,
  _original_transaction_id text,
  _expires_at timestamptz,
  _credits integer,
  _plan text,
  _monthly_credits integer,
  _daily_credits integer,
  _credit_bucket text,
  _credit_source text,
  _environment text,
  _raw jsonb DEFAULT '{}'::jsonb,
  _purchase_time timestamptz DEFAULT now()
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _existing public.apple_purchases%ROWTYPE;
  _grant jsonb;
  _balance public.user_credit_balances%ROWTYPE;
  _balance_json jsonb := '{}'::jsonb;
  _credits_added integer := 0;
  _effective_purchase_time timestamptz := COALESCE(_purchase_time, now());
  _effective_expires_at timestamptz := CASE WHEN _product_type = 'subs' THEN COALESCE(_expires_at, COALESCE(_purchase_time, now()) + interval '1 month') ELSE NULL END;
  _period_key text;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RETURN jsonb_build_object('success', false, 'error', 'forbidden', 'creditsAdded', 0, 'credits_added', 0);
  END IF;

  IF _user_id IS NULL OR _transaction_id IS NULL OR length(trim(_transaction_id)) = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_payment_payload', 'creditsAdded', 0, 'credits_added', 0);
  END IF;

  IF _product_type NOT IN ('subs','inapp') THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_product_type', 'creditsAdded', 0, 'credits_added', 0);
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('apple_payment:' || _transaction_id));
  PERFORM public.ensure_credit_balance(_user_id);

  SELECT * INTO _existing FROM public.apple_purchases WHERE transaction_id = _transaction_id FOR UPDATE;

  IF FOUND AND _existing.purchase_state = 'credits_granted' THEN
    SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
    RETURN jsonb_build_object(
      'success', true,
      'status', 'already_processed',
      'alreadyProcessed', true,
      'duplicate', true,
      'creditsAdded', 0,
      'credits_added', 0,
      'subscriptionActive', _existing.expires_at IS NOT NULL AND _existing.expires_at > now(),
      'expiryDate', _existing.expires_at,
      'balance', jsonb_build_object(
        'daily', COALESCE(_balance.daily_credits, 0),
        'monthly', COALESCE(_balance.monthly_credits, 0),
        'topup', COALESCE(_balance.topup_credits, 0),
        'bonus', COALESCE(_balance.bonus_credits, 0)
      )
    );
  END IF;

  INSERT INTO public.apple_purchases (
    user_id, transaction_id, original_transaction_id, product_id, product_type,
    environment, purchase_state, purchase_time, expires_at, raw_response
  ) VALUES (
    _user_id, _transaction_id, _original_transaction_id, _product_id, _product_type,
    _environment, 'verified', _effective_purchase_time, _effective_expires_at, COALESCE(_raw, '{}'::jsonb)
  )
  ON CONFLICT (transaction_id) DO UPDATE SET
    user_id = EXCLUDED.user_id,
    original_transaction_id = EXCLUDED.original_transaction_id,
    product_id = EXCLUDED.product_id,
    environment = EXCLUDED.environment,
    expires_at = EXCLUDED.expires_at,
    raw_response = EXCLUDED.raw_response,
    updated_at = now();

  IF _product_type = 'subs' THEN
    IF _plan IS NULL OR _monthly_credits IS NULL OR _daily_credits IS NULL THEN
      RETURN jsonb_build_object('success', false, 'error', 'subscription_plan_details_missing', 'retryable', true, 'creditsAdded', 0, 'credits_added', 0);
    END IF;

    _period_key := 'apple:' || _transaction_id;

    INSERT INTO public.user_entitlements (
      user_id, plan, status, source, product_id, purchase_token,
      current_period_start, current_period_end, last_credit_allocation_period, updated_at
    ) VALUES (
      _user_id, _plan, 'active', 'apple_app_store', _product_id, 'apple:' || _transaction_id,
      _effective_purchase_time, _effective_expires_at, _period_key, now()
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

    INSERT INTO public.apple_subscriptions (
      user_id, original_transaction_id, product_id, status, environment, auto_renew,
      expires_at, last_transaction_id, raw_response, updated_at
    ) VALUES (
      _user_id, COALESCE(_original_transaction_id, _transaction_id), _product_id, 'active', _environment, true,
      _effective_expires_at, _transaction_id, COALESCE(_raw, '{}'::jsonb), now()
    )
    ON CONFLICT (original_transaction_id) DO UPDATE SET
      user_id = EXCLUDED.user_id,
      product_id = EXCLUDED.product_id,
      status = 'active',
      environment = EXCLUDED.environment,
      auto_renew = true,
      expires_at = EXCLUDED.expires_at,
      last_transaction_id = EXCLUDED.last_transaction_id,
      raw_response = EXCLUDED.raw_response,
      updated_at = now();

    IF COALESCE(_credits, 0) > 0 THEN
      _grant := public.grant_credits(
        _user_id, 'subscription', 'monthly', _credits, COALESCE(_credit_source, 'apple_purchase_or_renewal'),
        _period_key,
        jsonb_build_object('productId', _product_id, 'transactionId', _transaction_id, 'originalTransactionId', _original_transaction_id, 'expiryTime', _effective_expires_at, 'store', 'apple')
      );
    ELSE
      _grant := jsonb_build_object('result', 'skipped');
    END IF;
  ELSE
    IF COALESCE(_credits, 0) <= 0 THEN
      RETURN jsonb_build_object('success', false, 'error', 'invalid_credit_amount', 'creditsAdded', 0, 'credits_added', 0);
    END IF;
    _grant := public.grant_credits(
      _user_id, 'topup', COALESCE(_credit_bucket, 'topup'), _credits, COALESCE(_credit_source, 'apple_topup'),
      'apple:' || _transaction_id,
      jsonb_build_object('productId', _product_id, 'transactionId', _transaction_id, 'store', 'apple')
    );
  END IF;

  IF _grant ? 'error' THEN
    UPDATE public.apple_purchases
    SET purchase_state = 'credit_grant_failed',
        raw_response = raw_response || jsonb_build_object('credit_error', _grant, 'failed_at', now()),
        updated_at = now()
    WHERE transaction_id = _transaction_id;
    RETURN jsonb_build_object('success', false, 'error', _grant->>'error', 'retryable', true, 'creditsAdded', 0, 'credits_added', 0);
  END IF;

  _credits_added := CASE WHEN _grant->>'result' = 'success' THEN COALESCE(_credits, 0) ELSE 0 END;
  _balance_json := COALESCE(_grant->'balance', '{}'::jsonb);

  INSERT INTO public.purchases (
    user_id, product_id, purchase_token, order_id, type, amount,
    purchase_time, expiry_time, status, raw_response
  ) VALUES (
    _user_id, _product_id, 'apple:' || _transaction_id, _transaction_id,
    CASE WHEN _product_type = 'subs' THEN 'subscription' ELSE 'one_time' END,
    COALESCE(_credits, 0), _effective_purchase_time, _effective_expires_at,
    CASE WHEN _credits_added > 0 THEN 'credited' ELSE 'verified_duplicate_credit' END,
    COALESCE(_raw, '{}'::jsonb) || jsonb_build_object('store', 'apple', 'credits_added', _credits_added)
  )
  ON CONFLICT (purchase_token) DO NOTHING;

  UPDATE public.apple_purchases
  SET purchase_state = 'credits_granted',
      credits_added = _credits_added,
      raw_response = raw_response || jsonb_build_object('credit_result', _grant, 'processed_at', now()),
      updated_at = now()
  WHERE transaction_id = _transaction_id;

  PERFORM public.sync_legacy_credit_balance(_user_id);

  RETURN jsonb_build_object(
    'success', true,
    'status', 'credits_granted',
    'alreadyProcessed', false,
    'creditsAdded', _credits_added,
    'credits_added', _credits_added,
    'subscriptionActive', _product_type = 'subs' AND _effective_expires_at > now(),
    'expiryDate', _effective_expires_at,
    'balance', _balance_json,
    'payment_id', _transaction_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.process_apple_payment(uuid, text, text, text, text, timestamptz, integer, text, integer, integer, text, text, text, jsonb, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_apple_payment(uuid, text, text, text, text, timestamptz, integer, text, integer, integer, text, text, text, jsonb, timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.sync_apple_subscription_state(
  _original_transaction_id text,
  _status text,
  _expires_at timestamptz,
  _auto_renew boolean,
  _product_id text DEFAULT NULL,
  _raw jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _sub public.apple_subscriptions%ROWTYPE;
  _entitlement_status text;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RETURN jsonb_build_object('success', false, 'error', 'forbidden');
  END IF;

  SELECT * INTO _sub FROM public.apple_subscriptions WHERE original_transaction_id = _original_transaction_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'unknown_subscription');
  END IF;

  UPDATE public.apple_subscriptions
  SET status = _status,
      expires_at = COALESCE(_expires_at, expires_at),
      auto_renew = COALESCE(_auto_renew, auto_renew),
      product_id = COALESCE(_product_id, product_id),
      raw_response = COALESCE(_raw, '{}'::jsonb),
      updated_at = now()
  WHERE original_transaction_id = _original_transaction_id;

  _entitlement_status := CASE
    WHEN _status IN ('active', 'grace', 'billing_retry') THEN CASE WHEN _status = 'active' THEN 'active' ELSE 'grace' END
    ELSE 'expired'
  END;

  UPDATE public.user_entitlements
  SET status = _entitlement_status,
      current_period_end = COALESCE(_expires_at, current_period_end),
      updated_at = now()
  WHERE user_id = _sub.user_id AND source = 'apple_app_store';

  IF _entitlement_status = 'expired' THEN
    UPDATE public.user_subscriptions
    SET billing_cycle_end = LEAST(COALESCE(_expires_at, now()), COALESCE(billing_cycle_end, now())),
        updated_at = now()
    WHERE user_id = _sub.user_id;
  ELSE
    UPDATE public.user_subscriptions
    SET billing_cycle_end = COALESCE(_expires_at, billing_cycle_end),
        updated_at = now()
    WHERE user_id = _sub.user_id;
  END IF;

  RETURN jsonb_build_object('success', true, 'user_id', _sub.user_id, 'status', _entitlement_status);
END;
$$;

REVOKE ALL ON FUNCTION public.sync_apple_subscription_state(text, text, timestamptz, boolean, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_apple_subscription_state(text, text, timestamptz, boolean, text, jsonb) TO service_role;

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
  _expires_at timestamptz,
  _credits integer,
  _plan text DEFAULT NULL,
  _monthly_credits integer DEFAULT NULL,
  _daily_credits integer DEFAULT NULL,
  _credit_type text DEFAULT 'topup',
  _credit_bucket text DEFAULT 'topup',
  _credit_source text DEFAULT 'google_play_topup',
  _credit_reference_id text DEFAULT NULL,
  _raw_response jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _existing public.google_play_purchases%ROWTYPE;
  _grant jsonb;
  _reference text := COALESCE(_credit_reference_id, _purchase_token);
  _period_key text;
  _balance jsonb;
  _credits_added integer := 0;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RETURN jsonb_build_object('success', false, 'error', 'forbidden', 'credits_added', 0);
  END IF;

  IF _user_id IS NULL OR _purchase_token IS NULL OR length(_purchase_token) = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_payment_payload', 'credits_added', 0);
  END IF;

  IF _product_type NOT IN ('subs', 'inapp') THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_product_type', 'credits_added', 0);
  END IF;

  IF COALESCE(_credits, 0) <= 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_credit_amount', 'credits_added', 0);
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('google_play_payment:' || _purchase_token));
  PERFORM public.ensure_credit_balance(_user_id);

  SELECT * INTO _existing
  FROM public.google_play_purchases
  WHERE purchase_token = _purchase_token
  FOR UPDATE;

  IF FOUND AND _existing.user_id IS DISTINCT FROM _user_id THEN
    RETURN jsonb_build_object('success', false, 'error', 'payment_belongs_to_another_user', 'credits_added', 0);
  END IF;

  INSERT INTO public.google_play_purchases (
    user_id, product_id, product_type, purchase_token, order_id, purchase_state,
    acknowledged, consumed, verified_at, expires_at, raw_response, updated_at
  ) VALUES (
    _user_id, _product_id, _product_type, _purchase_token, _order_id, 'verified_pending_credit',
    _acknowledged, _consumed, now(), _expires_at,
    _raw_response || jsonb_build_object('verified_product_id', _verified_product_id, 'processing_started_at', now()),
    now()
  )
  ON CONFLICT (purchase_token) DO UPDATE SET
    product_id = EXCLUDED.product_id,
    product_type = EXCLUDED.product_type,
    order_id = COALESCE(EXCLUDED.order_id, public.google_play_purchases.order_id),
    purchase_state = 'verified_pending_credit',
    acknowledged = EXCLUDED.acknowledged,
    consumed = EXCLUDED.consumed,
    verified_at = now(),
    expires_at = EXCLUDED.expires_at,
    raw_response = EXCLUDED.raw_response,
    updated_at = now();

  IF _product_type = 'subs' THEN
    IF _plan IS NULL OR _monthly_credits IS NULL OR _daily_credits IS NULL THEN
      UPDATE public.google_play_purchases
      SET purchase_state = 'processing_error',
          raw_response = _raw_response || jsonb_build_object('error', 'subscription_plan_details_missing', 'failed_at', now()),
          updated_at = now()
      WHERE purchase_token = _purchase_token;
      RETURN jsonb_build_object('success', false, 'error', 'subscription_plan_details_missing', 'credits_added', 0, 'retryable', true);
    END IF;

    _period_key := COALESCE(_reference, _product_id || ':' || COALESCE(_expires_at::text, _purchase_token));

    INSERT INTO public.user_entitlements (
      user_id, plan, status, source, product_id, purchase_token,
      current_period_start, current_period_end, last_credit_allocation_period, updated_at
    ) VALUES (
      _user_id, _plan, CASE WHEN _purchase_state = 'grace' THEN 'grace' ELSE 'active' END, 'google_play',
      _product_id, _purchase_token, now(), _expires_at, _period_key, now()
    )
    ON CONFLICT (user_id) DO UPDATE SET
      plan = EXCLUDED.plan,
      status = EXCLUDED.status,
      source = EXCLUDED.source,
      product_id = EXCLUDED.product_id,
      purchase_token = EXCLUDED.purchase_token,
      current_period_start = EXCLUDED.current_period_start,
      current_period_end = EXCLUDED.current_period_end,
      last_credit_allocation_period = EXCLUDED.last_credit_allocation_period,
      updated_at = now();

    UPDATE public.user_subscriptions
    SET plan = _plan,
        monthly_credits = _monthly_credits,
        monthly_credits_used = 0,
        daily_credits = _daily_credits,
        daily_credits_used = 0,
        billing_cycle_start = now(),
        billing_cycle_end = _expires_at,
        updated_at = now()
    WHERE user_id = _user_id;

    IF NOT FOUND THEN
      INSERT INTO public.user_subscriptions (
        user_id, plan, monthly_credits, monthly_credits_used, daily_credits, daily_credits_used,
        billing_cycle_start, billing_cycle_end
      ) VALUES (
        _user_id, _plan, _monthly_credits, 0, _daily_credits, 0, now(), _expires_at
      );
    END IF;

    _grant := public.grant_credits(
      _user_id, 'subscription', 'monthly', _credits, 'google_play_purchase_or_renewal',
      _period_key, jsonb_build_object('productId', _product_id, 'verifiedProductId', _verified_product_id, 'orderId', _order_id, 'purchaseToken', _purchase_token)
    );
  ELSE
    _grant := public.grant_credits(
      _user_id, _credit_type, _credit_bucket, _credits, _credit_source, _reference,
      jsonb_build_object('productId', _product_id, 'verifiedProductId', _verified_product_id, 'orderId', _order_id, 'purchaseToken', _purchase_token)
    );
  END IF;

  IF _grant ? 'error' THEN
    UPDATE public.google_play_purchases
    SET purchase_state = 'credit_grant_failed',
        raw_response = _raw_response || jsonb_build_object('verified_product_id', _verified_product_id, 'credit_error', _grant, 'failed_at', now()),
        updated_at = now()
    WHERE purchase_token = _purchase_token;
    RETURN jsonb_build_object('success', false, 'error', _grant->>'error', 'credits_added', 0, 'retryable', true, 'payment_id', _purchase_token);
  END IF;

  _credits_added := CASE WHEN _grant->>'result' = 'success' THEN _credits ELSE 0 END;
  _balance := COALESCE(_grant->'balance', '{}'::jsonb);

  UPDATE public.google_play_purchases
  SET purchase_state = CASE WHEN _credits_added > 0 THEN 'credits_granted' ELSE 'duplicate_verified' END,
      raw_response = _raw_response || jsonb_build_object(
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
    'status', CASE WHEN _credits_added > 0 THEN 'credits_granted' ELSE 'duplicate_verified' END,
    'credits_added', _credits_added,
    'duplicate', _credits_added = 0,
    'balance', _balance,
    'payment_id', _purchase_token,
    'order_id', _order_id
  );
EXCEPTION WHEN OTHERS THEN
  INSERT INTO public.google_play_purchases (
    user_id, product_id, product_type, purchase_token, order_id, purchase_state,
    acknowledged, consumed, verified_at, expires_at, raw_response, updated_at
  ) VALUES (
    _user_id, _product_id, COALESCE(NULLIF(_product_type, ''), 'inapp'), _purchase_token, _order_id, 'processing_error',
    COALESCE(_acknowledged, false), COALESCE(_consumed, false), now(), _expires_at,
    COALESCE(_raw_response, '{}'::jsonb) || jsonb_build_object('error', SQLERRM, 'failed_at', now()), now()
  )
  ON CONFLICT (purchase_token) DO UPDATE SET
    purchase_state = 'processing_error',
    raw_response = COALESCE(public.google_play_purchases.raw_response, '{}'::jsonb) || jsonb_build_object('error', SQLERRM, 'failed_at', now()),
    updated_at = now();

  RETURN jsonb_build_object('success', false, 'error', SQLERRM, 'credits_added', 0, 'retryable', true, 'payment_id', _purchase_token);
END;
$$;

REVOKE ALL ON FUNCTION public.process_google_play_payment(uuid, text, text, text, text, text, text, boolean, boolean, timestamptz, integer, text, integer, integer, text, text, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.process_google_play_payment(uuid, text, text, text, text, text, text, boolean, boolean, timestamptz, integer, text, integer, integer, text, text, text, text, jsonb) FROM anon;
REVOKE ALL ON FUNCTION public.process_google_play_payment(uuid, text, text, text, text, text, text, boolean, boolean, timestamptz, integer, text, integer, integer, text, text, text, text, jsonb) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.process_google_play_payment(uuid, text, text, text, text, text, text, boolean, boolean, timestamptz, integer, text, integer, integer, text, text, text, text, jsonb) TO service_role;
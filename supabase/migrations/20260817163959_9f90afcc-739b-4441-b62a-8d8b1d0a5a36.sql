-- Guard: never downgrade a user based on a STALE Google Play purchase token.
-- A renewing user gets a NEW purchase token; the reconciler may still process the
-- previous (now EXPIRED) token afterwards and wipe the fresh entitlement.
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
    _local_status := 'on_hold';
    _keep_premium := _still_entitled;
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
          current_period_end = GREATEST(COALESCE(_expiry_time, current_period_end), COALESCE(current_period_end, _expiry_time)),
          updated_at = _now
      WHERE id = _entitlement.id;
    END IF;

    UPDATE public.user_subscriptions
    SET billing_cycle_end = GREATEST(COALESCE(_expiry_time, billing_cycle_end), COALESCE(billing_cycle_end, _expiry_time)),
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
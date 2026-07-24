-- Phase C: grace-period + authoritative Google Play reconciliation.

-- 1. Local expiry jobs must NEVER unilaterally downgrade a Google Play user
--    or any user currently in a provider-declared soft state
--    (grace / on_hold / paused). Only the authoritative reconciler is
--    allowed to downgrade Play subscribers.

CREATE OR REPLACE FUNCTION public.expire_lapsed_plans()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_count integer := 0;
  v_skipped_grace integer := 0;
  v_skipped_play  integer := 0;
  r record;
  e record;
BEGIN
  FOR r IN
    SELECT us.user_id
    FROM public.user_subscriptions us
    WHERE us.plan IN ('starter_plus','trader','pro')
      AND us.billing_cycle_end IS NOT NULL
      AND us.billing_cycle_end < now()
      AND COALESCE(us.razorpay_subscription_status, '') NOT IN ('active','authenticated')
  LOOP
    SELECT plan, status, source, current_period_end
      INTO e
      FROM public.user_entitlements
     WHERE user_id = r.user_id
     LIMIT 1;

    -- Skip Google Play users entirely: only the authoritative reconciler
    -- (which calls Google) may downgrade them. Grace / on_hold / paused
    -- also protect against downgrade regardless of provider.
    IF FOUND AND e.source = 'google_play' THEN
      v_skipped_play := v_skipped_play + 1;
      CONTINUE;
    END IF;
    IF FOUND AND e.status IN ('grace','on_hold','paused') THEN
      v_skipped_grace := v_skipped_grace + 1;
      CONTINUE;
    END IF;

    UPDATE public.user_subscriptions
    SET plan = 'starter',
        monthly_credits = 0,
        monthly_credits_used = 0,
        daily_credits = 0,
        daily_credits_used = 0,
        billing_cycle_end = NULL,
        subscription_cancel_at_cycle_end = false,
        updated_at = now()
    WHERE user_id = r.user_id;

    UPDATE public.user_credit_balances
    SET daily_credits = 0,
        monthly_credits = 0,
        daily_credit_date = (now() AT TIME ZONE 'Asia/Kolkata')::date,
        updated_at = now()
    WHERE user_id = r.user_id;

    UPDATE public.user_entitlements
    SET plan = 'starter',
        status = 'active',
        source = 'free',
        current_period_end = NULL,
        updated_at = now()
    WHERE user_id = r.user_id;

    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'downgraded', v_count,
    'skipped_grace', v_skipped_grace,
    'skipped_google_play', v_skipped_play,
    'ran_at', now()
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.expire_overdue_subscriptions()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE affected int;
BEGIN
  PERFORM set_config('app.system_downgrade', 'on', true);
  WITH candidates AS (
    SELECT us.user_id
    FROM public.user_subscriptions us
    LEFT JOIN public.user_entitlements ue ON ue.user_id = us.user_id
    WHERE us.plan IN ('starter_plus','trader','pro')
      AND us.billing_cycle_end IS NOT NULL
      AND us.billing_cycle_end <= now()
      -- Do NOT downgrade Google Play users here — reconciler owns them.
      AND COALESCE(ue.source, 'free') <> 'google_play'
      -- Do NOT downgrade users in provider soft-states.
      AND COALESCE(ue.status, 'active') NOT IN ('grace','on_hold','paused')
  ),
  downgraded AS (
    UPDATE public.user_subscriptions us
       SET plan = 'starter',
           monthly_credits = 0,
           monthly_credits_used = 0,
           daily_credits = 0,
           daily_credits_used = 0,
           razorpay_subscription_status = CASE
             WHEN razorpay_subscription_status IN ('active','authenticated','created') THEN 'expired'
             ELSE razorpay_subscription_status
           END,
           updated_at = now()
      FROM candidates c
     WHERE us.user_id = c.user_id
     RETURNING 1
  )
  SELECT count(*) INTO affected FROM downgraded;
  PERFORM set_config('app.system_downgrade', 'off', true);
  RETURN affected;
END;
$function$;

-- 2. Lazy client-triggered sync: keep grace users on their paid plan.
--    Only downgrade when status is already 'active' AND authoritative
--    period end has passed. Grace users are handled by the authoritative
--    reconciler exclusively.

CREATE OR REPLACE FUNCTION public.sync_expired_google_play_entitlement(_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _now timestamptz := now();
  _entitlement record;
BEGIN
  IF auth.uid() IS DISTINCT FROM _user_id AND auth.role() <> 'service_role' THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  SELECT * INTO _entitlement
  FROM public.user_entitlements
  WHERE user_id = _user_id
  LIMIT 1;

  -- Only downgrade when the local expiry has passed AND the user is not
  -- currently in a provider soft state. Grace / on_hold / paused users
  -- retain Premium here; the authoritative Google reconciler decides.
  IF FOUND
     AND _entitlement.status = 'active'
     AND _entitlement.current_period_end IS NOT NULL
     AND _entitlement.current_period_end <= _now THEN
    UPDATE public.user_entitlements
    SET status = 'expired', updated_at = _now
    WHERE id = _entitlement.id;

    UPDATE public.user_subscriptions
    SET plan = 'starter',
        monthly_credits = 0,
        monthly_credits_used = 0,
        daily_credits = 0,
        daily_credits_used = 0,
        billing_cycle_end = _entitlement.current_period_end,
        updated_at = _now
    WHERE user_id = _user_id
      AND billing_cycle_end IS NOT NULL
      AND billing_cycle_end <= _now;

    RETURN jsonb_build_object('subscriptionActive', false, 'expired', true, 'expiryDate', _entitlement.current_period_end);
  END IF;

  RETURN jsonb_build_object(
    'subscriptionActive',
      FOUND
      AND _entitlement.status IN ('active','grace','on_hold','paused','cancelled','trial')
      AND (_entitlement.current_period_end IS NULL OR _entitlement.current_period_end > _now),
    'expired', false,
    'inGrace', FOUND AND _entitlement.status IN ('grace','on_hold','paused'),
    'expiryDate', CASE WHEN FOUND THEN _entitlement.current_period_end ELSE NULL END
  );
END;
$function$;

-- 3. Server-side reconciler helper: authoritatively updates a Google Play
--    subscription's local state from Google's subscriptionsv2 response.
--    Called by the reconcile-play-subscriptions edge function and by
--    payment-webhook after RTDN verification. Never grants credits — only
--    reflects entitlement/period state. Credit granting stays on the
--    existing process_google_play_payment path (which owns cycle
--    idempotency).

CREATE OR REPLACE FUNCTION public.mark_google_play_entitlement_state(
  _user_id uuid,
  _purchase_token text,
  _product_id text,
  _plan text,
  _google_state text,          -- SUBSCRIPTION_STATE_* from Google
  _expiry_time timestamptz,    -- authoritative expiryTime from Google
  _auto_renewing boolean,
  _cancel_reason text DEFAULT NULL
)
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
BEGIN
  -- Map Google's authoritative state → local entitlement status.
  -- ACTIVE / IN_GRACE_PERIOD / CANCELED-with-future-expiry all keep Premium.
  -- ON_HOLD, PAUSED keep Premium ONLY while Google's expiryTime is future.
  -- EXPIRED / any state with expiryTime <= now → downgrade.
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
    -- Auto-renew off but paid through _expiry_time.
    _local_status := 'cancelled';
    _keep_premium := _still_entitled;
  ELSIF _google_state IN ('SUBSCRIPTION_STATE_EXPIRED','SUBSCRIPTION_STATE_REVOKED') THEN
    _local_status := CASE WHEN _google_state = 'SUBSCRIPTION_STATE_REVOKED' THEN 'revoked' ELSE 'expired' END;
    _keep_premium := false;
  ELSE
    -- Unknown state: conservatively keep whatever premium the user has,
    -- but flag on_hold so the next reconcile picks it up.
    _local_status := 'on_hold';
    _keep_premium := _still_entitled;
  END IF;

  SELECT * INTO _entitlement FROM public.user_entitlements WHERE user_id = _user_id LIMIT 1;

  IF _keep_premium THEN
    IF NOT FOUND THEN
      INSERT INTO public.user_entitlements (user_id, plan, status, source, product_id, purchase_token, current_period_end, updated_at)
      VALUES (_user_id, COALESCE(_plan, 'starter_plus'), _local_status, 'google_play', _product_id, _purchase_token, _expiry_time, _now);
    ELSE
      UPDATE public.user_entitlements
      SET plan = COALESCE(_plan, plan),
          status = _local_status,
          source = 'google_play',
          product_id = COALESCE(_product_id, product_id),
          purchase_token = COALESCE(_purchase_token, purchase_token),
          current_period_end = COALESCE(_expiry_time, current_period_end),
          updated_at = _now
      WHERE id = _entitlement.id;
    END IF;

    -- Extend the subscription's local billing cycle to match Google's
    -- authoritative expiryTime so no local cron unilaterally downgrades.
    UPDATE public.user_subscriptions
    SET billing_cycle_end = COALESCE(_expiry_time, billing_cycle_end),
        subscription_cancel_at_cycle_end = CASE WHEN _google_state = 'SUBSCRIPTION_STATE_CANCELED' THEN true ELSE subscription_cancel_at_cycle_end END,
        updated_at = _now
    WHERE user_id = _user_id;

    RETURN jsonb_build_object(
      'kept_premium', true,
      'status', _local_status,
      'expiry', _expiry_time,
      'google_state', _google_state
    );
  END IF;

  -- Not entitled: downgrade to starter.
  PERFORM set_config('app.system_downgrade', 'on', true);

  UPDATE public.user_entitlements
  SET plan = 'starter',
      status = _local_status,
      source = 'free',
      current_period_end = _expiry_time,
      updated_at = _now
  WHERE user_id = _user_id;

  UPDATE public.user_subscriptions
  SET plan = 'starter',
      monthly_credits = 0,
      monthly_credits_used = 0,
      daily_credits = 0,
      daily_credits_used = 0,
      billing_cycle_end = COALESCE(_expiry_time, billing_cycle_end),
      subscription_cancel_at_cycle_end = false,
      updated_at = _now
  WHERE user_id = _user_id;

  UPDATE public.user_credit_balances
  SET daily_credits = 0,
      monthly_credits = 0,
      daily_credit_date = (now() AT TIME ZONE 'Asia/Kolkata')::date,
      updated_at = _now
  WHERE user_id = _user_id;

  UPDATE public.google_play_purchases
  SET purchase_state = _local_status,
      updated_at = _now
  WHERE purchase_token = _purchase_token;

  PERFORM set_config('app.system_downgrade', 'off', true);

  RETURN jsonb_build_object(
    'kept_premium', false,
    'status', _local_status,
    'expiry', _expiry_time,
    'google_state', _google_state,
    'downgraded', true
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.mark_google_play_entitlement_state(uuid, text, text, text, text, timestamptz, boolean, text) TO service_role;
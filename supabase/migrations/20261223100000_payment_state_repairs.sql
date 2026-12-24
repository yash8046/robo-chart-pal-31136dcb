-- Payment and entitlement repairs. Apply BEFORE deploying the matching edge
-- functions (payment-webhook, reconcile-*, apple-notifications, razorpay-*).
-- Nothing here changes existing balances, purchases or plans when it runs: it
-- only replaces functions, adds one function and schedules one job.
--
-- Long functions are patched in place from their deployed definition so the
-- rest of their body cannot drift; every patch fails loudly if its anchor text
-- is missing.

CREATE OR REPLACE FUNCTION pg_temp.patch_function(_fn regprocedure, _from text, _to text)
RETURNS void LANGUAGE plpgsql AS $patch$
DECLARE _def text := pg_get_functiondef(_fn);
BEGIN
  IF position(_to IN _def) > 0 THEN RETURN; END IF;
  IF position(_from IN _def) = 0 THEN RAISE EXCEPTION 'patch anchor not found in %', _fn; END IF;
  EXECUTE replace(_def, _from, _to);
END $patch$;

-- 1. Google Play lifecycle --------------------------------------------------
-- * A recovered subscription gets its plan back in user_subscriptions (the app
--   reads that table), its purchase row counts as paid again, and a genuinely
--   new Google period starts a new credit cycle.
-- * Only other purchases that are really entitled block a downgrade.
-- * An admin grant or another store's plan is never removed by an old token.
CREATE OR REPLACE FUNCTION public.mark_google_play_entitlement_state(
  _user_id uuid, _purchase_token text, _product_id text, _plan text, _google_state text,
  _expiry_time timestamp with time zone, _auto_renewing boolean, _cancel_reason text DEFAULT NULL::text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _now timestamptz := now();
  _still_entitled boolean := _expiry_time IS NOT NULL AND _expiry_time > now();
  _local_status text;
  _keep_premium boolean;
  _entitlement public.user_entitlements%ROWTYPE;
  _other_source boolean;
  _newer_token_expiry timestamptz;
  _was_downgraded boolean;
BEGIN
  CASE _google_state
    WHEN 'SUBSCRIPTION_STATE_ACTIVE' THEN _local_status := 'active'; _keep_premium := true;
    WHEN 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD' THEN _local_status := 'grace'; _keep_premium := _still_entitled;
    -- On hold = payment failed; access ends immediately.
    WHEN 'SUBSCRIPTION_STATE_ON_HOLD' THEN _local_status := 'on_hold'; _keep_premium := false;
    WHEN 'SUBSCRIPTION_STATE_PAUSED' THEN _local_status := 'paused'; _keep_premium := _still_entitled;
    WHEN 'SUBSCRIPTION_STATE_CANCELED' THEN _local_status := 'cancelled'; _keep_premium := _still_entitled;
    WHEN 'SUBSCRIPTION_STATE_EXPIRED' THEN _local_status := 'expired'; _keep_premium := false;
    WHEN 'SUBSCRIPTION_STATE_REVOKED' THEN _local_status := 'revoked'; _keep_premium := false;
    ELSE _local_status := 'on_hold'; _keep_premium := _still_entitled;
  END CASE;

  SELECT * INTO _entitlement FROM public.user_entitlements WHERE user_id = _user_id FOR UPDATE;
  _other_source := _entitlement.id IS NOT NULL
    AND COALESCE(_entitlement.source, 'free') NOT IN ('google_play', 'free', 'legacy')
    AND _entitlement.plan <> 'starter'
    AND _entitlement.current_period_end > _now;

  IF NOT _keep_premium THEN
    SELECT MAX(g.expires_at) INTO _newer_token_expiry
    FROM public.google_play_purchases g
    WHERE g.user_id = _user_id
      AND g.product_type = 'subs'
      AND g.purchase_token IS DISTINCT FROM _purchase_token
      AND g.expires_at > _now
      AND g.purchase_state NOT IN ('pending_verification', 'credited_pending_verification', 'on_hold',
        'expired', 'revoked', 'voided', 'processing_error', 'credit_grant_failed');

    IF _newer_token_expiry IS NOT NULL OR _other_source
       OR (_entitlement.purchase_token IS NOT NULL
           AND _entitlement.purchase_token IS DISTINCT FROM _purchase_token
           AND _entitlement.current_period_end > _now) THEN
      UPDATE public.google_play_purchases
         SET purchase_state = _local_status, updated_at = _now
       WHERE purchase_token = _purchase_token;
      RETURN jsonb_build_object('kept_premium', true, 'skipped_stale_token', true, 'status', _local_status,
        'expiry', _expiry_time, 'google_state', _google_state);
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
       SET daily_credits = 0, monthly_credits = 0, daily_credit_date = (_now AT TIME ZONE 'Asia/Kolkata')::date, updated_at = _now
     WHERE user_id = _user_id;

    UPDATE public.google_play_purchases
       SET purchase_state = _local_status, updated_at = _now
     WHERE purchase_token = _purchase_token;

    PERFORM set_config('app.system_downgrade', 'off', true);

    RETURN jsonb_build_object('kept_premium', false, 'status', _local_status, 'expiry', _expiry_time,
      'google_state', _google_state, 'downgraded', true);
  END IF;

  -- Do not let an older token, or a shorter store period, replace a longer one.
  IF (_other_source AND (_expiry_time IS NULL OR _expiry_time < _entitlement.current_period_end))
     OR (_entitlement.current_period_end > _now
         AND _expiry_time < _entitlement.current_period_end
         AND _entitlement.purchase_token IS DISTINCT FROM _purchase_token) THEN
    RETURN jsonb_build_object('kept_premium', true, 'skipped_stale_token', true, 'status', _entitlement.status,
      'google_state', _google_state);
  END IF;

  _was_downgraded := _entitlement.id IS NOT NULL AND _entitlement.plan = 'starter';

  IF _entitlement.id IS NULL THEN
    INSERT INTO public.user_entitlements (user_id, plan, status, source, product_id, purchase_token, current_period_start, current_period_end, updated_at)
    VALUES (_user_id, COALESCE(_plan, 'starter_plus'), _local_status, 'google_play', _product_id, _purchase_token, _now, _expiry_time, _now);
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

  UPDATE public.user_subscriptions
     SET plan = COALESCE(_plan, plan),
         -- Recovery after a downgrade is a new paid period only when Google's
         -- expiry moved forward; the refill keys off this start date.
         billing_cycle_start = CASE
           WHEN billing_cycle_start IS NULL
             OR (_was_downgraded AND _google_state = 'SUBSCRIPTION_STATE_ACTIVE'
                 AND _expiry_time > COALESCE(_entitlement.current_period_end, '-infinity'::timestamptz)) THEN _now
           ELSE billing_cycle_start END,
         billing_cycle_end = COALESCE(_expiry_time, billing_cycle_end),
         subscription_cancel_at_cycle_end = CASE
           WHEN _google_state = 'SUBSCRIPTION_STATE_CANCELED' THEN true
           WHEN _google_state = 'SUBSCRIPTION_STATE_ACTIVE' THEN NOT COALESCE(_auto_renewing, true)
           ELSE subscription_cancel_at_cycle_end END,
         updated_at = _now
   WHERE user_id = _user_id;

  -- Record Google's confirmed expiry so the monthly refill can see a genuine
  -- renewal. Rows still awaiting their first confirmed grant are left alone.
  UPDATE public.google_play_purchases
     SET expires_at = _expiry_time,
         verified_at = _now,
         purchase_state = CASE
           WHEN purchase_state IN ('credited_pending_verification', 'grace', 'on_hold', 'paused', 'cancelled', 'expired', 'revoked')
             THEN 'credits_granted' ELSE purchase_state END,
         updated_at = _now
   WHERE purchase_token = _purchase_token AND _expiry_time IS NOT NULL
     AND purchase_state <> 'pending_verification';

  RETURN jsonb_build_object('kept_premium', true, 'status', _local_status, 'expiry', _expiry_time, 'google_state', _google_state);
END;
$function$;

-- 2. Razorpay grants share process_google_play_payment but were stored as
-- source 'google_play', which every expiry job skips: a lapsed website plan
-- would never have ended.
SELECT pg_temp.patch_function(
  'public.process_google_play_payment(uuid,text,text,text,text,text,text,boolean,boolean,timestamptz,integer,text,integer,integer,text,text,text,text,jsonb,timestamptz,integer)'::regprocedure,
  $a$VALUES (_user_id, _plan, _entitlement_status, 'google_play', _product_id$a$,
  $b$VALUES (_user_id, _plan, _entitlement_status, CASE WHEN _raw_response->>'provider' = 'razorpay' THEN 'razorpay' ELSE 'google_play' END, _product_id$b$);

-- 3. Apple -------------------------------------------------------------------
-- A refunded transaction can never be credited again.
SELECT pg_temp.patch_function(
  'public.process_apple_payment(uuid,text,text,text,text,timestamptz,integer,text,integer,integer,text,text,text,jsonb,timestamptz)'::regprocedure,
  $a$  IF FOUND AND _existing.purchase_state = 'credits_granted' THEN$a$,
  $b$  IF _existing.purchase_state IN ('refunded', 'revoked') THEN
    RETURN jsonb_build_object('success', false, 'status', 'revoked', 'error', 'purchase_refunded', 'creditsAdded', 0, 'credits_added', 0);
  END IF;

  IF _existing.purchase_state = 'credits_granted' THEN$b$);

-- Sandbox purchases were stored as real, unverified revenue unless the buyer
-- was on the tester list. Apple's signed environment decides instead.
SELECT pg_temp.patch_function(
  'public.process_apple_payment(uuid,text,text,text,text,timestamptz,integer,text,integer,integer,text,text,text,jsonb,timestamptz)'::regprocedure,
  $a$    purchase_time, expiry_time, status, raw_response
  ) VALUES (
    _user_id, _product_id, 'apple:' || _transaction_id, _transaction_id,$a$,
  $b$    environment, purchase_type, is_test, verified_server_side,
    purchase_time, expiry_time, status, raw_response
  ) VALUES (
    _user_id, _product_id, 'apple:' || _transaction_id, _transaction_id,$b$);
SELECT pg_temp.patch_function(
  'public.process_apple_payment(uuid,text,text,text,text,timestamptz,integer,text,integer,integer,text,text,text,jsonb,timestamptz)'::regprocedure,
  $a$    COALESCE(_credits, 0), _effective_purchase_time, _effective_expires_at,$a$,
  $b$    COALESCE(_credits, 0),
    CASE WHEN _environment = 'Production' THEN 'production' ELSE 'test' END,
    CASE WHEN _environment = 'Production' THEN 'real' ELSE 'sandbox' END,
    _environment IS DISTINCT FROM 'Production', true,
    _effective_purchase_time, _effective_expires_at,$b$);

CREATE OR REPLACE FUNCTION public.sync_apple_subscription_state(
  _original_transaction_id text, _status text, _expires_at timestamp with time zone, _auto_renew boolean,
  _product_id text DEFAULT NULL::text, _raw jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _sub public.apple_subscriptions%ROWTYPE;
  _entitlement public.user_entitlements%ROWTYPE;
  _entitlement_status text := CASE _status
    WHEN 'active' THEN 'active'
    WHEN 'grace' THEN 'grace'
    WHEN 'billing_retry' THEN 'on_hold'
    WHEN 'revoked' THEN 'revoked'
    ELSE 'expired' END;
  -- Ended or refunded: access stops now, whatever period was originally paid.
  _ended boolean := _status NOT IN ('active', 'grace', 'billing_retry');
  _end timestamptz := CASE WHEN _ended THEN LEAST(COALESCE(_expires_at, now()), now()) ELSE _expires_at END;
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
         expires_at = COALESCE(_end, expires_at),
         auto_renew = COALESCE(_auto_renew, auto_renew),
         product_id = COALESCE(_product_id, product_id),
         raw_response = COALESCE(_raw, '{}'::jsonb),
         updated_at = now()
   WHERE id = _sub.id;

  SELECT * INTO _entitlement FROM public.user_entitlements WHERE user_id = _sub.user_id FOR UPDATE;

  -- The account may since have moved to Google Play, the website, an admin
  -- grant or another Apple subscription. Those are not this one's to change.
  IF _entitlement.source IS DISTINCT FROM 'apple_app_store'
     OR EXISTS (SELECT 1 FROM public.apple_purchases p
                 WHERE 'apple:' || p.transaction_id = _entitlement.purchase_token
                   AND COALESCE(p.original_transaction_id, p.transaction_id) <> _original_transaction_id) THEN
    RETURN jsonb_build_object('success', true, 'user_id', _sub.user_id, 'status', _entitlement_status, 'entitlement_unchanged', true);
  END IF;

  UPDATE public.user_entitlements
     SET status = _entitlement_status, current_period_end = COALESCE(_end, current_period_end), updated_at = now()
   WHERE id = _entitlement.id;

  -- expire_lapsed_plans turns an ended period into the free plan.
  UPDATE public.user_subscriptions
     SET billing_cycle_end = COALESCE(_end, billing_cycle_end),
         subscription_cancel_at_cycle_end = CASE WHEN _status = 'active' THEN NOT COALESCE(_auto_renew, true) ELSE subscription_cancel_at_cycle_end END,
         updated_at = now()
   WHERE user_id = _sub.user_id;

  RETURN jsonb_build_object('success', true, 'user_id', _sub.user_id, 'status', _entitlement_status);
END;
$function$;

-- 4. Refunded credit packs (all stores) --------------------------------------
-- Takes back at most what the pack granted and never pushes a balance below
-- zero, so credits already spent or bought separately are not touched.
CREATE OR REPLACE FUNCTION public.reverse_topup_purchase(_purchase_token text, _reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _purchase public.purchases%ROWTYPE;
  _balance public.user_credit_balances%ROWTYPE;
  _granted integer := 0;
  _taken integer := 0;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RETURN jsonb_build_object('success', false, 'error', 'forbidden');
  END IF;

  -- Same locks as the grant functions, so a grant and a refund cannot cross.
  PERFORM pg_advisory_xact_lock(hashtext('google_play_payment:' || _purchase_token));
  IF _purchase_token LIKE 'apple:%' THEN
    PERFORM pg_advisory_xact_lock(hashtext('apple_payment:' || substr(_purchase_token, 7)));
  END IF;

  SELECT * INTO _purchase FROM public.purchases WHERE purchase_token = _purchase_token FOR UPDATE;
  IF _purchase.type = 'subscription' THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_a_credit_pack');
  END IF;

  UPDATE public.google_play_purchases SET purchase_state = 'voided', updated_at = now()
   WHERE purchase_token = _purchase_token AND product_type = 'inapp';
  UPDATE public.apple_purchases SET purchase_state = 'refunded', updated_at = now()
   WHERE 'apple:' || transaction_id = _purchase_token AND product_type = 'inapp';

  IF _purchase.id IS NULL THEN
    RETURN jsonb_build_object('success', true, 'status', 'never_credited', 'creditsRemoved', 0);
  END IF;
  IF _purchase.status = 'refunded' THEN
    RETURN jsonb_build_object('success', true, 'status', 'already_reversed', 'creditsRemoved', 0);
  END IF;

  _granted := GREATEST(0, COALESCE((_purchase.raw_response->>'credits_added')::integer, 0));
  SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _purchase.user_id FOR UPDATE;
  _taken := LEAST(_granted, COALESCE(_balance.topup_credits, 0));

  UPDATE public.purchases SET status = 'refunded' WHERE id = _purchase.id;

  IF _taken > 0 THEN
    UPDATE public.user_credit_balances SET topup_credits = topup_credits - _taken, updated_at = now()
     WHERE user_id = _purchase.user_id;
    INSERT INTO public.credit_ledger (user_id, delta, bucket, kind, source, reference_id, idempotency_key, metadata, balance_after)
    VALUES (_purchase.user_id, -_taken, 'topup', 'rollback', 'purchase_refund', _purchase.id::text, 'refund:' || _purchase.id,
      jsonb_build_object('reason', _reason, 'product_id', _purchase.product_id, 'credits_granted', _granted),
      _balance.daily_credits + _balance.monthly_credits + _balance.topup_credits - _taken
        + CASE WHEN _balance.bonus_expires_at IS NULL OR _balance.bonus_expires_at > now() THEN _balance.bonus_credits ELSE 0 END)
    ON CONFLICT (user_id, idempotency_key) DO NOTHING;
    PERFORM public.sync_legacy_credit_balance(_purchase.user_id);
  END IF;

  RETURN jsonb_build_object('success', true, 'status', 'reversed', 'creditsGranted', _granted, 'creditsRemoved', _taken,
    'userId', _purchase.user_id);
END;
$function$;

-- 5. Entitlement reads and expiry --------------------------------------------
CREATE OR REPLACE FUNCTION public.effective_paid_plan(_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(
    (SELECT e.plan FROM public.user_entitlements e
      WHERE e.user_id = _user_id
        AND e.status = 'active'
        AND e.plan IS DISTINCT FROM 'starter'
        AND (e.current_period_end IS NULL OR e.current_period_end > now())
      ORDER BY e.updated_at DESC LIMIT 1),
    (SELECT s.plan FROM public.user_subscriptions s
      WHERE s.user_id = _user_id
        AND s.plan IS DISTINCT FROM 'starter'
        AND (s.billing_cycle_end IS NULL OR s.billing_cycle_end > now())
      LIMIT 1),
    'starter');
$function$;

-- The daily job used to change only user_subscriptions; the hourly job then no
-- longer saw the account, leaving a paid entitlement and unspent plan credits.
CREATE OR REPLACE FUNCTION public.expire_overdue_subscriptions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE _users uuid[];
BEGIN
  PERFORM set_config('app.system_downgrade', 'on', true);

  SELECT COALESCE(array_agg(us.user_id), '{}') INTO _users
    FROM public.user_subscriptions us
    LEFT JOIN public.user_entitlements ue ON ue.user_id = us.user_id
   WHERE us.plan IN ('starter_plus', 'trader', 'pro')
     AND us.billing_cycle_end <= now()
     -- Google Play accounts are ended only by the reconciler, which asks Google.
     AND COALESCE(ue.source, 'free') <> 'google_play'
     AND COALESCE(ue.status, 'active') NOT IN ('grace', 'on_hold', 'paused')
     AND NOT (COALESCE(ue.plan, 'starter') <> 'starter' AND ue.current_period_end > now());

  UPDATE public.user_subscriptions
     SET plan = 'starter', monthly_credits = 0, monthly_credits_used = 0, daily_credits = 0, daily_credits_used = 0,
         razorpay_subscription_status = CASE
           WHEN razorpay_subscription_status IN ('active', 'authenticated', 'created') THEN 'expired'
           ELSE razorpay_subscription_status END,
         updated_at = now()
   WHERE user_id = ANY (_users);

  UPDATE public.user_entitlements
     SET plan = 'starter', status = 'expired', source = 'free', updated_at = now()
   WHERE user_id = ANY (_users) AND plan <> 'starter';

  UPDATE public.user_credit_balances
     SET daily_credits = 0, monthly_credits = 0, daily_credit_date = (now() AT TIME ZONE 'Asia/Kolkata')::date, updated_at = now()
   WHERE user_id = ANY (_users);

  PERFORM set_config('app.system_downgrade', 'off', true);
  RETURN cardinality(_users);
END;
$function$;

-- 6. Webhook inbox: a worker that died mid-event left the row in 'processing'
-- (or 'received') forever, silently losing a paid charge.
CREATE OR REPLACE FUNCTION public.claim_billing_events(_limit integer DEFAULT 25)
RETURNS SETOF billing_provider_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
  UPDATE public.billing_provider_events e
     SET status = 'processing', attempt_count = e.attempt_count + 1, updated_at = now()
   WHERE e.id = ANY (ARRAY(
     SELECT c.id
       FROM public.billing_provider_events c
      WHERE (c.status = 'retry_pending' AND (c.next_retry_at IS NULL OR c.next_retry_at <= now()))
         OR (c.status IN ('processing', 'received') AND c.updated_at < now() - interval '15 minutes')
      ORDER BY c.next_retry_at NULLS FIRST, c.received_at
      LIMIT GREATEST(1, LEAST(_limit, 100))
      FOR UPDATE SKIP LOCKED))
   RETURNING e.*;
END;
$function$;

-- 7. Admin revenue: Apple and Razorpay sales were reported as Google Play.
SELECT pg_temp.patch_function('public.admin_revenue_summary(boolean)'::regprocedure,
  $a$        WHEN COALESCE(p.platform, '') IN ('playstore', 'google_play') THEN 'google_play'
        WHEN p.purchase_token IS NOT NULL THEN 'google_play'
        WHEN p.raw_response->>'provider' = 'razorpay' THEN 'razorpay'$a$,
  $b$        WHEN p.platform = 'appstore' OR p.purchase_token LIKE 'apple:%' THEN 'appstore'
        WHEN p.raw_response->>'provider' = 'razorpay' THEN 'razorpay'
        WHEN COALESCE(p.platform, 'playstore') = 'playstore' THEN 'google_play'$b$);

-- 8. AI analysis jobs: only the account that started a job may finish, fail or
-- release it. Any signed-in user could overwrite another user's result and send
-- them a notification. Two people analysing the same asset at once now get one
-- job each (the app already ran the analysis twice in that case); completed
-- results are still shared through ai_analysis_entitle.
SELECT pg_temp.patch_function('public.ai_analysis_start_job(text,text,text,text,text,boolean)'::regprocedure,
  'WHERE asset_key = _asset_key AND status IN (''queued'',''processing'')',
  'WHERE asset_key = _asset_key AND user_id = _uid AND status IN (''queued'',''processing'')');
SELECT pg_temp.patch_function(
  'public.ai_analysis_complete_job(uuid,jsonb,timestamptz,text,text,text,jsonb,timestamptz,boolean)'::regprocedure,
  'WHERE id = _job_id AND status <> ''completed''', 'WHERE id = _job_id AND user_id = _uid AND status <> ''completed''');
SELECT pg_temp.patch_function(
  'public.ai_analysis_complete_job(uuid,jsonb,timestamptz,text,text,text,jsonb,timestamptz,boolean)'::regprocedure,
  'FROM public.ai_analysis_jobs WHERE id = _job_id;', 'FROM public.ai_analysis_jobs WHERE id = _job_id AND user_id = _uid;');
SELECT pg_temp.patch_function('public.ai_analysis_fail_job(uuid,text)'::regprocedure,
  'WHERE id = _job_id', 'WHERE id = _job_id AND user_id = _uid');
SELECT pg_temp.patch_function('public.ai_analysis_release_job(uuid,text)'::regprocedure,
  'WHERE id = _job_id AND status', 'WHERE id = _job_id AND user_id = _uid AND status');

-- 9. Only the server may call the payment functions -------------------------
DO $$
DECLARE _sig text;
BEGIN
  FOREACH _sig IN ARRAY ARRAY[
    'public.mark_google_play_entitlement_state(uuid,text,text,text,text,timestamptz,boolean,text)',
    'public.process_apple_payment(uuid,text,text,text,text,timestamptz,integer,text,integer,integer,text,text,text,jsonb,timestamptz)',
    'public.sync_apple_subscription_state(text,text,timestamptz,boolean,text,jsonb)',
    'public.reverse_topup_purchase(text,text)',
    'public.expire_overdue_subscriptions()',
    'public.claim_billing_events(integer)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', _sig::regprocedure);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', _sig::regprocedure);
  END LOOP;
  REVOKE ALL ON FUNCTION public.ai_analysis_complete_job(uuid,jsonb,timestamptz,text,text,text,jsonb,timestamptz,boolean) FROM PUBLIC, anon;
  REVOKE ALL ON FUNCTION public.ai_analysis_fail_job(uuid,text) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.ai_analysis_complete_job(uuid,jsonb,timestamptz,text,text,text,jsonb,timestamptz,boolean) TO authenticated, service_role;
  GRANT EXECUTE ON FUNCTION public.ai_analysis_fail_job(uuid,text) TO authenticated, service_role;
  REVOKE ALL ON FUNCTION public.ai_analysis_release_job(uuid,text) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.ai_analysis_release_job(uuid,text) TO authenticated, service_role;
END $$;

-- The update trigger protects plan fields, but an account without a row could
-- have inserted one with any plan. The app only ever inserts the free plan.
ALTER POLICY "Users can insert own subscription" ON public.user_subscriptions
  WITH CHECK (auth.uid() = user_id AND plan = 'starter' AND billing_cycle_end IS NULL
    AND razorpay_subscription_id IS NULL AND bonus_credits <= 10);

-- Same for the legacy credit row, which a trigger copies into the real balance.
-- 10 is the welcome amount ensure_user_account gives.
ALTER POLICY "Users insert own credits" ON public.user_credits
  WITH CHECK (auth.uid() = user_id AND credits BETWEEN 0 AND 10);

-- Provider fields decide which subscription is reconciled and cancelled, so
-- only the server may change them.
SELECT pg_temp.patch_function('public.protect_subscription_sensitive_fields()'::regprocedure,
  E'     OR NEW.billing_cycle_end IS DISTINCT FROM OLD.billing_cycle_end\n  THEN',
  E'     OR NEW.billing_cycle_end IS DISTINCT FROM OLD.billing_cycle_end\n'
  || E'     OR NEW.razorpay_subscription_id IS DISTINCT FROM OLD.razorpay_subscription_id\n'
  || E'     OR NEW.razorpay_subscription_status IS DISTINCT FROM OLD.razorpay_subscription_status\n'
  || E'     OR NEW.razorpay_customer_id IS DISTINCT FROM OLD.razorpay_customer_id\n'
  || E'     OR NEW.subscription_cancel_at_cycle_end IS DISTINCT FROM OLD.subscription_cancel_at_cycle_end\n'
  || E'     OR NEW.is_test IS DISTINCT FROM OLD.is_test\n'
  || E'     OR NEW.environment IS DISTINCT FROM OLD.environment\n  THEN');

-- The app calls this on start to end a lapsed plan, but the trigger above took
-- it for a user editing their own plan and rejected the whole call.
SELECT pg_temp.patch_function('public.sync_expired_google_play_entitlement(uuid)'::regprocedure,
  E'    UPDATE public.user_subscriptions\n    SET plan = ''starter'',',
  E'    PERFORM set_config(''app.system_downgrade'', ''on'', true);\n    UPDATE public.user_subscriptions\n    SET plan = ''starter'',');
SELECT pg_temp.patch_function('public.sync_expired_google_play_entitlement(uuid)'::regprocedure,
  E'    RETURN jsonb_build_object(''subscriptionActive'', false, ''expired'', true,',
  E'    PERFORM set_config(''app.system_downgrade'', ''off'', true);\n    RETURN jsonb_build_object(''subscriptionActive'', false, ''expired'', true,');

-- 10. The Apple reconciler existed but was never scheduled. Its command is
-- copied from the Razorpay job so no URL or key has to be written here.
DO $$
DECLARE _command text;
BEGIN
  IF to_regclass('cron.job') IS NULL THEN RETURN; END IF;
  SELECT command INTO _command FROM cron.job WHERE jobname = 'reconcile-razorpay-subscriptions-hourly';
  IF _command IS NULL THEN
    RAISE WARNING 'reconcile-apple-subscriptions not scheduled: no job to copy from';
    RETURN;
  END IF;
  PERFORM cron.schedule('reconcile-apple-subscriptions-hourly', '37 * * * *',
    replace(_command, 'reconcile-razorpay-subscriptions', 'reconcile-apple-subscriptions'));
END $$;

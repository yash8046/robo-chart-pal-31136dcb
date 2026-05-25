
-- 1) Sweep function: downgrade any paid plan whose cycle has ended
CREATE OR REPLACE FUNCTION public.expire_lapsed_plans()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_count integer := 0;
  r record;
BEGIN
  FOR r IN
    SELECT user_id
    FROM public.user_subscriptions
    WHERE plan IN ('starter_plus','trader','pro')
      AND billing_cycle_end IS NOT NULL
      AND billing_cycle_end < now()
      AND COALESCE(razorpay_subscription_status, '') NOT IN ('active','authenticated')
  LOOP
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

    -- Zero out the unified balance (preserve topup which user paid for directly)
    UPDATE public.user_credit_balances
    SET daily_credits = 0,
        monthly_credits = 0,
        daily_credit_date = (now() AT TIME ZONE 'Asia/Kolkata')::date,
        updated_at = now()
    WHERE user_id = r.user_id;

    -- Flip entitlement to free
    UPDATE public.user_entitlements
    SET plan = 'starter',
        status = 'active',
        source = 'free',
        current_period_end = NULL,
        updated_at = now()
    WHERE user_id = r.user_id;

    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object('downgraded', v_count, 'ran_at', now());
END;
$$;

REVOKE ALL ON FUNCTION public.expire_lapsed_plans() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.expire_lapsed_plans() TO service_role;

-- 2) Patch admin_set_plan so Starter immediately wipes credits too
CREATE OR REPLACE FUNCTION public.admin_set_plan(_user_id uuid, _plan text, _duration_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_monthly integer;
  v_daily integer;
  v_cycle_end timestamptz;
  v_days integer := COALESCE(_duration_days, 30);
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF _plan NOT IN ('starter','starter_plus','trader','pro') THEN
    RAISE EXCEPTION 'invalid_plan';
  END IF;
  IF v_days < 1 OR v_days > 3650 THEN
    RAISE EXCEPTION 'invalid_duration';
  END IF;

  v_monthly := CASE _plan
    WHEN 'starter' THEN 0
    WHEN 'starter_plus' THEN 20
    WHEN 'trader' THEN 100
    WHEN 'pro' THEN 250
  END;
  v_daily := CASE WHEN _plan = 'starter' THEN 0 ELSE 5 END;

  v_cycle_end := CASE WHEN _plan = 'starter' THEN NULL ELSE now() + (v_days || ' days')::interval END;

  INSERT INTO public.user_subscriptions (user_id, plan, monthly_credits, monthly_credits_used, daily_credits, daily_credits_used, billing_cycle_start, billing_cycle_end)
  VALUES (_user_id, _plan, v_monthly, 0, v_daily, 0, now(), v_cycle_end)
  ON CONFLICT (user_id) DO UPDATE SET
    plan = EXCLUDED.plan,
    monthly_credits = EXCLUDED.monthly_credits,
    monthly_credits_used = 0,
    daily_credits = EXCLUDED.daily_credits,
    daily_credits_used = 0,
    billing_cycle_start = now(),
    billing_cycle_end = EXCLUDED.billing_cycle_end,
    subscription_cancel_at_cycle_end = false,
    updated_at = now();

  UPDATE public.user_credit_balances
  SET monthly_credits = v_monthly,
      daily_credits = v_daily,
      daily_credit_date = (now() AT TIME ZONE 'Asia/Kolkata')::date,
      updated_at = now()
  WHERE user_id = _user_id;

  UPDATE public.user_entitlements
  SET plan = _plan,
      status = 'active',
      source = CASE WHEN _plan = 'starter' THEN 'free' ELSE 'admin_grant' END,
      current_period_end = v_cycle_end,
      updated_at = now()
  WHERE user_id = _user_id;

  PERFORM public.write_admin_audit('set_plan', 'user', _user_id::text,
    jsonb_build_object('plan', _plan, 'monthly_credits', v_monthly, 'duration_days', v_days));

  RETURN jsonb_build_object('ok', true, 'plan', _plan, 'monthly_credits', v_monthly, 'daily_credits', v_daily, 'duration_days', v_days);
END;
$$;

-- 3) Hourly sweep
DO $$
BEGIN
  PERFORM cron.unschedule('expire-lapsed-plans-hourly');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'expire-lapsed-plans-hourly',
  '15 * * * *',
  $$ SELECT public.expire_lapsed_plans(); $$
);

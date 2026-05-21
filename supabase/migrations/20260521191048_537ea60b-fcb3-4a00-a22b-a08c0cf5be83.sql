
-- Fix Pro monthly credits 500 -> 250 in both admin_set_plan overloads
CREATE OR REPLACE FUNCTION public.admin_set_plan(_user_id uuid, _plan text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_monthly integer;
  v_cycle_end timestamptz;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF _plan NOT IN ('starter','starter_plus','trader','pro') THEN
    RAISE EXCEPTION 'invalid_plan';
  END IF;

  v_monthly := CASE _plan
    WHEN 'starter' THEN 0
    WHEN 'starter_plus' THEN 20
    WHEN 'trader' THEN 100
    WHEN 'pro' THEN 250
  END;

  v_cycle_end := CASE WHEN _plan = 'starter' THEN NULL ELSE now() + interval '30 days' END;

  INSERT INTO public.user_subscriptions (user_id, plan, monthly_credits, monthly_credits_used, billing_cycle_start, billing_cycle_end)
  VALUES (_user_id, _plan, v_monthly, 0, now(), v_cycle_end)
  ON CONFLICT (user_id) DO UPDATE SET
    plan = EXCLUDED.plan,
    monthly_credits = EXCLUDED.monthly_credits,
    monthly_credits_used = 0,
    billing_cycle_start = now(),
    billing_cycle_end = EXCLUDED.billing_cycle_end,
    subscription_cancel_at_cycle_end = false,
    updated_at = now();

  PERFORM public.write_admin_audit('set_plan', 'user', _user_id::text,
    jsonb_build_object('plan', _plan, 'monthly_credits', v_monthly));

  RETURN jsonb_build_object('ok', true, 'plan', _plan, 'monthly_credits', v_monthly);
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_plan(_user_id uuid, _plan text, _duration_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_monthly integer;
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

  v_cycle_end := CASE WHEN _plan = 'starter' THEN NULL ELSE now() + (v_days || ' days')::interval END;

  INSERT INTO public.user_subscriptions (user_id, plan, monthly_credits, monthly_credits_used, billing_cycle_start, billing_cycle_end)
  VALUES (_user_id, _plan, v_monthly, 0, now(), v_cycle_end)
  ON CONFLICT (user_id) DO UPDATE SET
    plan = EXCLUDED.plan,
    monthly_credits = EXCLUDED.monthly_credits,
    monthly_credits_used = 0,
    billing_cycle_start = now(),
    billing_cycle_end = EXCLUDED.billing_cycle_end,
    subscription_cancel_at_cycle_end = false,
    updated_at = now();

  PERFORM public.write_admin_audit('set_plan', 'user', _user_id::text,
    jsonb_build_object('plan', _plan, 'monthly_credits', v_monthly, 'duration_days', v_days));

  RETURN jsonb_build_object('ok', true, 'plan', _plan, 'monthly_credits', v_monthly, 'duration_days', v_days);
END;
$function$;

-- Free plan gets 0 daily credits; paid plans keep 5
CREATE OR REPLACE FUNCTION public.allocate_daily_subscription_credits(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  _balance public.user_credit_balances%ROWTYPE;
  _plan text;
  _daily_amount integer;
BEGIN
  PERFORM public.ensure_credit_balance(_user_id);

  SELECT COALESCE(e.plan, 'starter') INTO _plan
  FROM public.user_entitlements e
  WHERE e.user_id = _user_id AND e.status = 'active'
  ORDER BY e.updated_at DESC
  LIMIT 1;

  IF _plan IS NULL THEN _plan := 'starter'; END IF;

  -- Free plan: no daily credits. Paid plans: 5 daily credits.
  _daily_amount := CASE WHEN _plan = 'starter' THEN 0 ELSE 5 END;

  SELECT * INTO _balance FROM public.user_credit_balances
  WHERE user_id = _user_id FOR UPDATE;

  IF _balance.daily_credit_date IS DISTINCT FROM _today THEN
    UPDATE public.user_credit_balances
    SET daily_credits = _daily_amount,
        daily_credit_date = _today,
        updated_at = now()
    WHERE user_id = _user_id;
  END IF;

  SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
  RETURN jsonb_build_object(
    'plan', _plan,
    'allocated', _daily_amount,
    'date', _today,
    'balance', jsonb_build_object(
      'daily', _balance.daily_credits,
      'monthly', _balance.monthly_credits,
      'topup', _balance.topup_credits,
      'bonus', _balance.bonus_credits
    )
  );
END;
$function$;

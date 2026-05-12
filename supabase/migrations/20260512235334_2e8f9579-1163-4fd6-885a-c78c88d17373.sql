-- Daily subscription credits auto-allocation + route daily login rewards to bonus

CREATE OR REPLACE FUNCTION public.allocate_daily_subscription_credits(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  _balance public.user_credit_balances%ROWTYPE;
  _plan text;
  _daily_amount integer := 5;
BEGIN
  PERFORM public.ensure_credit_balance(_user_id);

  SELECT COALESCE(e.plan, 'starter') INTO _plan
  FROM public.user_entitlements e
  WHERE e.user_id = _user_id AND e.status = 'active'
  ORDER BY e.updated_at DESC
  LIMIT 1;

  IF _plan IS NULL THEN _plan := 'starter'; END IF;

  -- All plans (including free) get 5 daily credits per current PLAN_LIMITS
  _daily_amount := 5;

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
$$;

-- Wire allocation into ensure_credit_balance so every credit operation refreshes daily
CREATE OR REPLACE FUNCTION public.ensure_credit_balance(_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  INSERT INTO public.user_credit_balances (user_id, bonus_credits, bonus_expires_at, daily_credits, daily_credit_date)
  VALUES (_user_id, 10, now() + interval '30 days', 5, _today)
  ON CONFLICT (user_id) DO NOTHING;

  -- Refresh daily credits if not yet allocated today
  UPDATE public.user_credit_balances
  SET daily_credits = 5, daily_credit_date = _today, updated_at = now()
  WHERE user_id = _user_id
    AND (daily_credit_date IS DISTINCT FROM _today);
END;
$$;
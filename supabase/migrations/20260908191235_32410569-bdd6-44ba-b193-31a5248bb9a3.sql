CREATE OR REPLACE FUNCTION public.effective_paid_plan(_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT COALESCE(
    (SELECT e.plan FROM public.user_entitlements e
      WHERE e.user_id = _user_id
        AND e.status = 'active'
        AND e.plan IS DISTINCT FROM 'starter'
      ORDER BY e.updated_at DESC LIMIT 1),
    (SELECT s.plan FROM public.user_subscriptions s
      WHERE s.user_id = _user_id
        AND s.plan IS DISTINCT FROM 'starter'
        AND (s.billing_cycle_end IS NULL OR s.billing_cycle_end > now())
      LIMIT 1),
    'starter');
$$;

CREATE OR REPLACE FUNCTION public.ensure_credit_balance(_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  _month_key text;
  _sub record; _plan_monthly int; _plan_daily int; _daily_plan text;
  _prev_key text; _prev_credits int;
BEGIN
  INSERT INTO public.user_credit_balances (user_id, bonus_credits, bonus_expires_at, daily_credits, daily_credit_date)
  VALUES (_user_id, 10, now()+interval '30 days', 0, _today)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT plan, billing_cycle_start, billing_cycle_end, monthly_credits, monthly_credits_used
    INTO _sub FROM public.user_subscriptions WHERE user_id=_user_id LIMIT 1;

  -- Daily allowance follows the plan the member effectively holds: an active
  -- entitlement wins, otherwise a still-valid subscription row. This prevents
  -- paid members being reset as free when the two records disagree.
  _daily_plan := public.effective_paid_plan(_user_id);
  _plan_daily := CASE _daily_plan
    WHEN 'starter_plus' THEN 5 WHEN 'trader' THEN 5 WHEN 'pro' THEN 5 ELSE 0 END;

  UPDATE public.user_credit_balances
     SET daily_credits=_plan_daily, daily_credit_date=_today, updated_at=now()
   WHERE user_id=_user_id
     AND (daily_credit_date IS DISTINCT FROM _today OR daily_credits > _plan_daily);

  IF _sub.plan IS NOT NULL THEN
    _plan_monthly := CASE _sub.plan
      WHEN 'starter_plus' THEN 20 WHEN 'trader' THEN 100 WHEN 'pro' THEN 250 ELSE 0 END;
    IF _plan_monthly > 0
       AND _sub.billing_cycle_start IS NOT NULL
       AND _sub.billing_cycle_start <= now()
       AND (_sub.billing_cycle_end IS NULL OR _sub.billing_cycle_end > now()) THEN

      _month_key := public.billing_period_key(_sub.billing_cycle_start);

      SELECT monthly_period_key, monthly_credits
        INTO _prev_key, _prev_credits
        FROM public.user_credit_balances WHERE user_id=_user_id;

      IF _prev_key IS NULL OR _month_key > _prev_key THEN
        UPDATE public.user_credit_balances
           SET monthly_credits=_plan_monthly, monthly_period_key=_month_key, updated_at=now()
         WHERE user_id=_user_id;

        PERFORM set_config('app.system_downgrade','on', true);
        UPDATE public.user_subscriptions
           SET monthly_credits=_plan_monthly, monthly_credits_used=0, updated_at=now()
         WHERE user_id=_user_id;
        PERFORM set_config('app.system_downgrade','off', true);

        INSERT INTO public.credit_refill_audit(
          user_id, plan, previous_month_key, new_month_key,
          monthly_credits_before, monthly_credits_after, reason,
          billing_cycle_start, billing_cycle_end)
        VALUES (
          _user_id, _sub.plan, _prev_key, _month_key,
          _prev_credits, _plan_monthly,
          CASE WHEN _prev_key IS NULL THEN 'initial_grant' ELSE 'verified_renewal' END,
          _sub.billing_cycle_start, _sub.billing_cycle_end);
      ELSIF _prev_key IS DISTINCT FROM _month_key THEN
        UPDATE public.user_credit_balances
           SET monthly_period_key=_month_key, updated_at=now()
         WHERE user_id=_user_id;
      END IF;
    END IF;
  END IF;
END;
$function$;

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

  _plan := public.effective_paid_plan(_user_id);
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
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
  _cycle_start timestamptz; _cycle_end timestamptz;
  _ent_start timestamptz; _ent_end timestamptz;
BEGIN
  INSERT INTO public.user_credit_balances (user_id, bonus_credits, bonus_expires_at, daily_credits, daily_credit_date)
  VALUES (_user_id, 10, now()+interval '30 days', 0, _today)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT plan, billing_cycle_start, billing_cycle_end, monthly_credits, monthly_credits_used
    INTO _sub FROM public.user_subscriptions WHERE user_id=_user_id LIMIT 1;

  _daily_plan := public.effective_paid_plan(_user_id);
  _plan_daily := CASE _daily_plan
    WHEN 'starter_plus' THEN 5 WHEN 'trader' THEN 5 WHEN 'pro' THEN 5 ELSE 0 END;

  UPDATE public.user_credit_balances
     SET daily_credits=_plan_daily, daily_credit_date=_today, updated_at=now()
   WHERE user_id=_user_id
     AND (daily_credit_date IS DISTINCT FROM _today OR daily_credits > _plan_daily);

  _plan_monthly := CASE _daily_plan
    WHEN 'starter_plus' THEN 20 WHEN 'trader' THEN 100 WHEN 'pro' THEN 250 ELSE 0 END;

  SELECT e.current_period_start, e.current_period_end
    INTO _ent_start, _ent_end
    FROM public.user_entitlements e
   WHERE e.user_id = _user_id AND e.status = 'active'
   ORDER BY e.updated_at DESC LIMIT 1;

  _cycle_start := _sub.billing_cycle_start;
  _cycle_end := _sub.billing_cycle_end;

  -- Fall back to the active access period when the stored subscription cycle is
  -- missing or has already lapsed (admin grants, extensions, provider lag).
  IF _cycle_start IS NULL OR (_cycle_end IS NOT NULL AND _cycle_end <= now()) THEN
    IF _ent_start IS NOT NULL AND (_ent_end IS NULL OR _ent_end > now()) THEN
      _cycle_start := _ent_start;
      _cycle_end := _ent_end;
    END IF;
  END IF;

  IF _plan_monthly > 0
     AND _cycle_start IS NOT NULL
     AND _cycle_start <= now()
     AND (_cycle_end IS NULL OR _cycle_end > now()) THEN

    _month_key := public.cycle_period_key(_cycle_start);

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
        _user_id, _daily_plan, _prev_key, _month_key,
        _prev_credits, _plan_monthly,
        CASE
          WHEN _prev_key IS NULL THEN 'initial_grant'
          WHEN split_part(_prev_key, '#', 1) = split_part(_month_key, '#', 1) THEN 'anniversary_rollover'
          ELSE 'verified_renewal'
        END,
        _cycle_start, _cycle_end);
    ELSIF _prev_key IS DISTINCT FROM _month_key THEN
      UPDATE public.user_credit_balances
         SET monthly_period_key=_month_key, updated_at=now()
       WHERE user_id=_user_id;
    END IF;
  END IF;
END;
$function$;

SELECT public.renew_monthly_credits_for_all();
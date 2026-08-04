CREATE OR REPLACE FUNCTION public.billing_period_key(_cycle_start timestamptz)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  -- Event-driven key: identifies the CURRENT verified billing cycle only.
  -- It changes exclusively when billing_cycle_start advances, which happens
  -- solely after a verified renewal transaction is processed. It must never
  -- roll forward with the calendar or the anniversary date.
  SELECT CASE
    WHEN _cycle_start IS NULL THEN NULL
    ELSE 'c' || to_char(_cycle_start AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')
  END
$$;

CREATE OR REPLACE FUNCTION public.ensure_credit_balance(_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  _month_key text;
  _sub record; _plan_monthly int; _plan_daily int;
  _prev_key text; _prev_credits int;
BEGIN
  INSERT INTO public.user_credit_balances (user_id, bonus_credits, bonus_expires_at, daily_credits, daily_credit_date)
  VALUES (_user_id, 10, now()+interval '30 days', 0, _today)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT plan, billing_cycle_start, billing_cycle_end, monthly_credits, monthly_credits_used
    INTO _sub FROM public.user_subscriptions WHERE user_id=_user_id LIMIT 1;

  _plan_daily := CASE COALESCE(_sub.plan,'starter')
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

      -- Key of the CURRENT verified cycle. Only a verified renewal (which
      -- moves billing_cycle_start forward) can change this value.
      _month_key := public.billing_period_key(_sub.billing_cycle_start);

      SELECT monthly_period_key, monthly_credits
        INTO _prev_key, _prev_credits
        FROM public.user_credit_balances WHERE user_id=_user_id;

      -- Grant only for a cycle we have never granted for. Never re-grant a
      -- key we already saw (duplicate webhooks / restore purchases / retries)
      -- and never grant "backwards".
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
        -- Stale/legacy key format: repair the pointer WITHOUT granting credits.
        UPDATE public.user_credit_balances
           SET monthly_period_key=_month_key, updated_at=now()
         WHERE user_id=_user_id;
      END IF;
    END IF;
  END IF;
END;
$$;
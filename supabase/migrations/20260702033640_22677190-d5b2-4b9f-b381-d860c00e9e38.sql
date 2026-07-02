
CREATE OR REPLACE FUNCTION public.ensure_credit_balance(_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  _sub record;
  _plan_monthly integer;
  _cycle_key text;
BEGIN
  INSERT INTO public.user_credit_balances (user_id, bonus_credits, bonus_expires_at, daily_credits, daily_credit_date)
  VALUES (_user_id, 10, now() + interval '30 days', 5, _today)
  ON CONFLICT (user_id) DO NOTHING;

  UPDATE public.user_credit_balances
  SET daily_credits = 5, daily_credit_date = _today, updated_at = now()
  WHERE user_id = _user_id
    AND (daily_credit_date IS DISTINCT FROM _today);

  SELECT plan, billing_cycle_start, billing_cycle_end, monthly_credits, monthly_credits_used
    INTO _sub
    FROM public.user_subscriptions
   WHERE user_id = _user_id
   LIMIT 1;

  IF _sub.plan IS NOT NULL THEN
    _plan_monthly := CASE _sub.plan
      WHEN 'starter_plus' THEN 20
      WHEN 'trader'       THEN 100
      WHEN 'pro'          THEN 250
      ELSE 0
    END;

    IF _plan_monthly > 0
       AND _sub.billing_cycle_start IS NOT NULL
       AND _sub.billing_cycle_start <= now()
       AND (_sub.billing_cycle_end IS NULL OR _sub.billing_cycle_end > now()) THEN
      _cycle_key := to_char(_sub.billing_cycle_start, 'YYYY-MM-DD"T"HH24:MI:SSOF');

      IF NOT EXISTS (
        SELECT 1 FROM public.user_credit_balances
        WHERE user_id = _user_id AND monthly_period_key = _cycle_key
      ) THEN
        UPDATE public.user_credit_balances
           SET monthly_credits = _plan_monthly,
               monthly_period_key = _cycle_key,
               updated_at = now()
         WHERE user_id = _user_id;

        -- Bypass the "sensitive fields" guard for this system maintenance path.
        PERFORM set_config('app.system_downgrade', 'on', true);
        UPDATE public.user_subscriptions
           SET monthly_credits = _plan_monthly,
               monthly_credits_used = 0,
               updated_at = now()
         WHERE user_id = _user_id;
        PERFORM set_config('app.system_downgrade', 'off', true);
      END IF;
    END IF;
  END IF;
END;
$$;

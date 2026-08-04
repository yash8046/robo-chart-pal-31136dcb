CREATE OR REPLACE FUNCTION public.billing_period_key(_cycle_start timestamptz)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN _cycle_start IS NULL THEN NULL
    ELSE 'c' || to_char(
      (_cycle_start + (
        ((EXTRACT(YEAR FROM age(now(), _cycle_start)) * 12)
         + EXTRACT(MONTH FROM age(now(), _cycle_start)))::int || ' months'
      )::interval) AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')
  END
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

      -- Anniversary-based period key (e.g. purchased on the 17th -> refills on the 17th)
      _month_key := public.billing_period_key(_sub.billing_cycle_start);

      SELECT monthly_period_key, monthly_credits
        INTO _prev_key, _prev_credits
        FROM public.user_credit_balances WHERE user_id=_user_id;

      IF _prev_key IS DISTINCT FROM _month_key THEN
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
          CASE WHEN _prev_key IS NULL THEN 'initial_grant'
               WHEN _prev_key < _month_key THEN 'cycle_rollover'
               ELSE 'key_repair' END,
          _sub.billing_cycle_start, _sub.billing_cycle_end);
      END IF;
    END IF;
  END IF;
END; $function$;

-- Backfill: migrate existing calendar-month keys to the equivalent anniversary key
-- so this change does not trigger an immediate extra refill.
UPDATE public.user_credit_balances b
   SET monthly_period_key = public.billing_period_key(s.billing_cycle_start),
       updated_at = now()
  FROM public.user_subscriptions s
 WHERE s.user_id = b.user_id
   AND s.billing_cycle_start IS NOT NULL
   AND b.monthly_period_key IS NOT NULL
   AND b.monthly_period_key NOT LIKE 'c%';
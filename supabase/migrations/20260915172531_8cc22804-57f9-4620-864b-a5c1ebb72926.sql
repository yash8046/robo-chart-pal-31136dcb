-- Anniversary-aware billing period key. Behaves exactly like billing_period_key
-- for the first month of a cycle (so existing stored keys stay valid), then
-- advances once per whole elapsed month inside the same cycle. This is what was
-- missing: cycles longer than a month (yearly plans, admin-granted or extended
-- plans) never advanced their key, so monthly credits were granted once and
-- never refreshed.
CREATE OR REPLACE FUNCTION public.cycle_period_key(_cycle_start timestamptz)
RETURNS text
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN _cycle_start IS NULL THEN NULL
    ELSE 'c' || to_char(_cycle_start AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')
         || CASE
              WHEN months_elapsed.n > 0 THEN '#m' || lpad(months_elapsed.n::text, 2, '0')
              ELSE ''
            END
  END
  FROM (
    SELECT GREATEST(
      0,
      (EXTRACT(YEAR FROM d)::int * 12) + EXTRACT(MONTH FROM d)::int
    ) AS n
    FROM (
      SELECT age(
        date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata'),
        date_trunc('day', _cycle_start AT TIME ZONE 'Asia/Kolkata')
      ) AS d
    ) a
  ) months_elapsed
$$;

REVOKE ALL ON FUNCTION public.cycle_period_key(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cycle_period_key(timestamptz) TO service_role;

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
BEGIN
  INSERT INTO public.user_credit_balances (user_id, bonus_credits, bonus_expires_at, daily_credits, daily_credit_date)
  VALUES (_user_id, 10, now()+interval '30 days', 0, _today)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT plan, billing_cycle_start, billing_cycle_end, monthly_credits, monthly_credits_used
    INTO _sub FROM public.user_subscriptions WHERE user_id=_user_id LIMIT 1;

  -- Daily allowance follows the plan the member effectively holds: an active
  -- entitlement wins, otherwise a still-valid subscription row.
  _daily_plan := public.effective_paid_plan(_user_id);
  _plan_daily := CASE _daily_plan
    WHEN 'starter_plus' THEN 5 WHEN 'trader' THEN 5 WHEN 'pro' THEN 5 ELSE 0 END;

  UPDATE public.user_credit_balances
     SET daily_credits=_plan_daily, daily_credit_date=_today, updated_at=now()
   WHERE user_id=_user_id
     AND (daily_credit_date IS DISTINCT FROM _today OR daily_credits > _plan_daily);

  -- Monthly allowance uses the effective plan too, so an admin-granted
  -- entitlement is honoured even when the subscription row lags behind.
  _plan_monthly := CASE _daily_plan
    WHEN 'starter_plus' THEN 20 WHEN 'trader' THEN 100 WHEN 'pro' THEN 250 ELSE 0 END;

  _cycle_start := _sub.billing_cycle_start;
  _cycle_end := _sub.billing_cycle_end;
  IF _cycle_start IS NULL THEN
    SELECT e.current_period_start, e.current_period_end
      INTO _cycle_start, _cycle_end
      FROM public.user_entitlements e
     WHERE e.user_id = _user_id AND e.status = 'active'
     ORDER BY e.updated_at DESC LIMIT 1;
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

-- Nightly sweep so a member never has to open the app for their allowance to
-- appear, and so manual admin promotions are self-healing.
CREATE OR REPLACE FUNCTION public.renew_monthly_credits_for_all()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  r record;
  _checked int := 0;
  _anchored int := 0;
BEGIN
  FOR r IN
    SELECT DISTINCT u.user_id FROM (
      SELECT e.user_id FROM public.user_entitlements e
        WHERE e.status = 'active' AND e.plan IS DISTINCT FROM 'starter'
      UNION
      SELECT s.user_id FROM public.user_subscriptions s
        WHERE s.plan IS DISTINCT FROM 'starter'
          AND (s.billing_cycle_end IS NULL OR s.billing_cycle_end > now())
    ) u
  LOOP
    -- Members promoted by hand can lack a cycle anchor entirely; borrow the
    -- entitlement period so the monthly refresh has a date to count from.
    PERFORM set_config('app.system_downgrade','on', true);
    UPDATE public.user_subscriptions s
       SET billing_cycle_start = COALESCE(e.current_period_start, s.updated_at, now()),
           updated_at = now()
      FROM public.user_entitlements e
     WHERE s.user_id = r.user_id
       AND e.user_id = r.user_id
       AND e.status = 'active'
       AND s.billing_cycle_start IS NULL;
    IF FOUND THEN _anchored := _anchored + 1; END IF;
    PERFORM set_config('app.system_downgrade','off', true);

    PERFORM public.ensure_credit_balance(r.user_id);
    _checked := _checked + 1;
  END LOOP;

  RETURN jsonb_build_object('users_checked', _checked, 'cycle_anchors_filled', _anchored);
END;
$$;

REVOKE ALL ON FUNCTION public.renew_monthly_credits_for_all() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.renew_monthly_credits_for_all() TO service_role;

SELECT cron.unschedule('renew-monthly-subscription-credits')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname='renew-monthly-subscription-credits');

SELECT cron.schedule(
  'renew-monthly-subscription-credits',
  '40 18 * * *',
  $$ SELECT public.renew_monthly_credits_for_all(); $$
);

-- Catch up everyone who is overdue right now.
SELECT public.renew_monthly_credits_for_all();
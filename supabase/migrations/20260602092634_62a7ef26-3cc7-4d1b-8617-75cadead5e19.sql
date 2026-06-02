CREATE OR REPLACE FUNCTION public.ensure_credit_balance(_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  _plan text;
  _daily_amount integer;
BEGIN
  -- 1) Auto-expire any active entitlement whose billing period has ended.
  UPDATE public.user_entitlements
  SET status = 'expired', updated_at = now()
  WHERE user_id = _user_id
    AND status = 'active'
    AND current_period_end IS NOT NULL
    AND current_period_end < now();

  -- 2) Resolve effective plan AFTER potential expiry above.
  SELECT COALESCE(e.plan, 'starter') INTO _plan
  FROM public.user_entitlements e
  WHERE e.user_id = _user_id AND e.status = 'active'
  ORDER BY e.updated_at DESC
  LIMIT 1;

  IF _plan IS NULL THEN _plan := 'starter'; END IF;
  _daily_amount := CASE WHEN _plan = 'starter' THEN 0 ELSE 5 END;

  INSERT INTO public.user_credit_balances (user_id, bonus_credits, bonus_expires_at, daily_credits, daily_credit_date)
  VALUES (_user_id, 10, now() + interval '30 days', _daily_amount, _today)
  ON CONFLICT (user_id) DO NOTHING;

  -- 3) Daily rollover (existing behavior)
  UPDATE public.user_credit_balances
  SET daily_credits = _daily_amount, daily_credit_date = _today, updated_at = now()
  WHERE user_id = _user_id
    AND (daily_credit_date IS DISTINCT FROM _today);

  -- 4) If plan is starter (free or just-expired), force daily AND monthly to 0 immediately.
  IF _plan = 'starter' THEN
    UPDATE public.user_credit_balances
    SET daily_credits = 0,
        monthly_credits = 0,
        updated_at = now()
    WHERE user_id = _user_id
      AND (daily_credits > 0 OR monthly_credits > 0);
  END IF;
END;
$function$;

-- One-time cleanup: expire stale entitlements and zero credits for users now on starter
UPDATE public.user_entitlements
SET status = 'expired', updated_at = now()
WHERE status = 'active'
  AND current_period_end IS NOT NULL
  AND current_period_end < now();

UPDATE public.user_credit_balances ucb
SET daily_credits = 0, monthly_credits = 0, updated_at = now()
WHERE (ucb.daily_credits > 0 OR ucb.monthly_credits > 0)
  AND COALESCE((
    SELECT e.plan FROM public.user_entitlements e
    WHERE e.user_id = ucb.user_id AND e.status = 'active'
    ORDER BY e.updated_at DESC LIMIT 1
  ), 'starter') = 'starter';

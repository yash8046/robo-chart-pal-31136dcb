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
  UPDATE public.user_entitlements
  SET status = 'expired', updated_at = now()
  WHERE user_id = _user_id
    AND status = 'active'
    AND current_period_end IS NOT NULL
    AND current_period_end < now();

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

  -- Date rollover ONLY. Do NOT refill mid-day when daily_credits < allowance —
  -- that masks every consume call and lets paid users spend daily credits for free.
  UPDATE public.user_credit_balances
  SET daily_credits = _daily_amount,
      daily_credit_date = _today,
      updated_at = now()
  WHERE user_id = _user_id
    AND daily_credit_date IS DISTINCT FROM _today;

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
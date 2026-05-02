
CREATE OR REPLACE FUNCTION public.grant_credits(
  _user_id uuid,
  _type text,
  _bucket text,
  _amount integer,
  _source text,
  _reference_id text,
  _metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _balance public.user_credit_balances%ROWTYPE;
  _plan text;
  _daily_cap integer := 5;
  _monthly_cap integer := 0;
  _effective_amount integer;
  _current_value integer;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  IF _amount <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid_amount');
  END IF;

  PERFORM public.ensure_credit_balance(_user_id);
  PERFORM pg_advisory_xact_lock(hashtext(_user_id::text || ':' || _reference_id));

  -- Look up user plan from entitlements
  SELECT COALESCE(e.plan, 'starter') INTO _plan
  FROM public.user_entitlements e
  WHERE e.user_id = _user_id AND e.status = 'active'
  ORDER BY e.updated_at DESC
  LIMIT 1;

  IF _plan IS NULL THEN
    _plan := 'starter';
  END IF;

  -- Set monthly cap based on plan
  CASE _plan
    WHEN 'starter' THEN _monthly_cap := 0;
    WHEN 'starter_plus' THEN _monthly_cap := 20;
    WHEN 'trader' THEN _monthly_cap := 100;
    WHEN 'pro' THEN _monthly_cap := 250;
    ELSE _monthly_cap := 0;
  END CASE;

  -- Get current balance for capping
  SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id FOR UPDATE;

  IF _bucket = 'daily' THEN
    _current_value := _balance.daily_credits;
    _effective_amount := LEAST(_amount, GREATEST(0, _daily_cap - _current_value));
    IF _effective_amount > 0 THEN
      UPDATE public.user_credit_balances
      SET daily_credits = daily_credits + _effective_amount, updated_at = now()
      WHERE user_id = _user_id;
    END IF;
  ELSIF _bucket = 'monthly' THEN
    _current_value := _balance.monthly_credits;
    _effective_amount := LEAST(_amount, GREATEST(0, _monthly_cap - _current_value));
    IF _effective_amount > 0 THEN
      UPDATE public.user_credit_balances
      SET monthly_credits = monthly_credits + _effective_amount, updated_at = now()
      WHERE user_id = _user_id;
    END IF;
  ELSIF _bucket = 'topup' THEN
    -- Topup (purchased) credits have no cap
    _effective_amount := _amount;
    UPDATE public.user_credit_balances
    SET topup_credits = topup_credits + _effective_amount, updated_at = now()
    WHERE user_id = _user_id;
  ELSIF _bucket = 'bonus' THEN
    -- Bonus credits have no cap
    _effective_amount := _amount;
    UPDATE public.user_credit_balances
    SET bonus_credits = bonus_credits + _effective_amount, updated_at = now()
    WHERE user_id = _user_id;
  ELSE
    RETURN jsonb_build_object('error', 'invalid_bucket');
  END IF;

  SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
  RETURN jsonb_build_object('result', 'success', 'granted', _effective_amount, 'capped', _amount - COALESCE(_effective_amount, 0), 'balance', jsonb_build_object(
    'daily', _balance.daily_credits,
    'monthly', _balance.monthly_credits,
    'topup', _balance.topup_credits,
    'bonus', _balance.bonus_credits,
    'total', _balance.daily_credits + _balance.monthly_credits + _balance.topup_credits + _balance.bonus_credits
  ));
END;
$$;

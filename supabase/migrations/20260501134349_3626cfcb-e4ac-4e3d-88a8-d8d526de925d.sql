
-- 1. Update grant_credits to remove credit_ledger INSERT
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
BEGIN
  IF auth.role() <> 'service_role' THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  IF _amount <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid_amount');
  END IF;

  PERFORM public.ensure_credit_balance(_user_id);
  PERFORM pg_advisory_xact_lock(hashtext(_user_id::text || ':' || _reference_id));

  IF _bucket = 'daily' THEN
    UPDATE public.user_credit_balances
    SET daily_credits = daily_credits + _amount, updated_at = now()
    WHERE user_id = _user_id;
  ELSIF _bucket = 'monthly' THEN
    UPDATE public.user_credit_balances
    SET monthly_credits = monthly_credits + _amount, updated_at = now()
    WHERE user_id = _user_id;
  ELSIF _bucket = 'topup' THEN
    UPDATE public.user_credit_balances
    SET topup_credits = topup_credits + _amount, updated_at = now()
    WHERE user_id = _user_id;
  ELSIF _bucket = 'bonus' THEN
    UPDATE public.user_credit_balances
    SET bonus_credits = bonus_credits + _amount, updated_at = now()
    WHERE user_id = _user_id;
  ELSE
    RETURN jsonb_build_object('error', 'invalid_bucket');
  END IF;

  SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
  RETURN jsonb_build_object('result', 'success', 'balance', jsonb_build_object(
    'daily', _balance.daily_credits,
    'monthly', _balance.monthly_credits,
    'topup', _balance.topup_credits,
    'bonus', _balance.bonus_credits,
    'total', _balance.daily_credits + _balance.monthly_credits + _balance.topup_credits + _balance.bonus_credits
  ));
END;
$$;

-- 2. Update consume_credits to remove credit_ledger references
CREATE OR REPLACE FUNCTION public.consume_credits(
  _user_id uuid,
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
  _remaining integer;
  _from_daily integer := 0;
  _from_monthly integer := 0;
  _from_bonus integer := 0;
  _from_topup integer := 0;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  IF _amount <= 0 THEN
    RETURN jsonb_build_object('error', 'invalid_amount');
  END IF;

  PERFORM public.ensure_credit_balance(_user_id);
  PERFORM pg_advisory_xact_lock(hashtext(_user_id::text || ':' || _reference_id));

  SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id FOR UPDATE;

  IF (_balance.daily_credits + _balance.monthly_credits + _balance.bonus_credits + _balance.topup_credits) < _amount THEN
    RETURN jsonb_build_object('error', 'insufficient_credits', 'total', _balance.daily_credits + _balance.monthly_credits + _balance.bonus_credits + _balance.topup_credits);
  END IF;

  _remaining := _amount;
  _from_daily := LEAST(_balance.daily_credits, _remaining);
  _remaining := _remaining - _from_daily;
  _from_monthly := LEAST(_balance.monthly_credits, _remaining);
  _remaining := _remaining - _from_monthly;
  _from_bonus := LEAST(_balance.bonus_credits, _remaining);
  _remaining := _remaining - _from_bonus;
  _from_topup := LEAST(_balance.topup_credits, _remaining);

  UPDATE public.user_credit_balances
  SET daily_credits = daily_credits - _from_daily,
      monthly_credits = monthly_credits - _from_monthly,
      bonus_credits = bonus_credits - _from_bonus,
      topup_credits = topup_credits - _from_topup,
      updated_at = now()
  WHERE user_id = _user_id;

  SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
  RETURN jsonb_build_object('result', 'success', 'balance', jsonb_build_object(
    'daily', _balance.daily_credits,
    'monthly', _balance.monthly_credits,
    'topup', _balance.topup_credits,
    'bonus', _balance.bonus_credits,
    'total', _balance.daily_credits + _balance.monthly_credits + _balance.topup_credits + _balance.bonus_credits
  ));
END;
$$;

-- 3. Drop the credit_ledger table
DROP TABLE IF EXISTS public.credit_ledger;

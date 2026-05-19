
-- 1) admin_set_plan with optional duration
CREATE OR REPLACE FUNCTION public.admin_set_plan(
  _user_id uuid,
  _plan text,
  _duration_days integer DEFAULT 30
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_monthly integer;
  v_cycle_end timestamptz;
  v_days integer := COALESCE(_duration_days, 30);
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF _plan NOT IN ('starter','starter_plus','trader','pro') THEN
    RAISE EXCEPTION 'invalid_plan';
  END IF;
  IF v_days < 1 OR v_days > 3650 THEN
    RAISE EXCEPTION 'invalid_duration';
  END IF;

  v_monthly := CASE _plan
    WHEN 'starter' THEN 0
    WHEN 'starter_plus' THEN 20
    WHEN 'trader' THEN 100
    WHEN 'pro' THEN 500
  END;

  v_cycle_end := CASE WHEN _plan = 'starter' THEN NULL ELSE now() + (v_days || ' days')::interval END;

  INSERT INTO public.user_subscriptions (user_id, plan, monthly_credits, monthly_credits_used, billing_cycle_start, billing_cycle_end)
  VALUES (_user_id, _plan, v_monthly, 0, now(), v_cycle_end)
  ON CONFLICT (user_id) DO UPDATE SET
    plan = EXCLUDED.plan,
    monthly_credits = EXCLUDED.monthly_credits,
    monthly_credits_used = 0,
    billing_cycle_start = now(),
    billing_cycle_end = EXCLUDED.billing_cycle_end,
    subscription_cancel_at_cycle_end = false,
    updated_at = now();

  PERFORM public.write_admin_audit('set_plan', 'user', _user_id::text,
    jsonb_build_object('plan', _plan, 'monthly_credits', v_monthly, 'duration_days', v_days));

  RETURN jsonb_build_object('ok', true, 'plan', _plan, 'monthly_credits', v_monthly, 'duration_days', v_days, 'cycle_end', v_cycle_end);
END;
$$;

-- 2) admin_add_bonus_cash — add ₹ to a market balance
CREATE OR REPLACE FUNCTION public.admin_add_bonus_cash(
  _user_id uuid,
  _market text,
  _amount numeric,
  _note text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_balance numeric;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF _market NOT IN ('stock','crypto') THEN RAISE EXCEPTION 'invalid_market'; END IF;
  IF _amount IS NULL OR _amount = 0 THEN RAISE EXCEPTION 'invalid_amount'; END IF;

  INSERT INTO public.portfolio_balance (user_id, market, balance, initial_balance, currency)
  VALUES (_user_id, _market, GREATEST(0, 1000000 + _amount), 1000000, 'INR')
  ON CONFLICT (user_id, market) DO UPDATE SET
    balance = GREATEST(0, public.portfolio_balance.balance + _amount),
    updated_at = now()
  RETURNING balance INTO v_new_balance;

  PERFORM public.write_admin_audit('add_bonus_cash', 'user', _user_id::text,
    jsonb_build_object('market', _market, 'amount', _amount, 'note', _note, 'new_balance', v_new_balance));

  RETURN jsonb_build_object('ok', true, 'market', _market, 'amount', _amount, 'new_balance', v_new_balance);
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_add_bonus_cash(uuid, text, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_plan(uuid, text, integer) TO authenticated;

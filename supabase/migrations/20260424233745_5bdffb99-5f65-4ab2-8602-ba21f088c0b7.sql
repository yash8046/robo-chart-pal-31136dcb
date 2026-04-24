CREATE OR REPLACE FUNCTION public.sync_legacy_credit_balance(_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _balance public.user_credit_balances%ROWTYPE;
BEGIN
  SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
  IF FOUND THEN
    INSERT INTO public.user_credits (user_id, credits)
    VALUES (_user_id, _balance.daily_credits + _balance.monthly_credits + _balance.topup_credits + _balance.bonus_credits)
    ON CONFLICT (user_id)
    DO UPDATE SET credits = EXCLUDED.credits, updated_at = now();

    UPDATE public.user_subscriptions
    SET purchased_credits = _balance.topup_credits,
        updated_at = now()
    WHERE user_id = _user_id;
  END IF;
END;
$$;
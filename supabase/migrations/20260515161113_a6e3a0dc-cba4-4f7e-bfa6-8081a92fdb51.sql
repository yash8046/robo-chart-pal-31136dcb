CREATE OR REPLACE FUNCTION public.admin_set_credits(_user_id uuid, _daily integer, _monthly integer, _bonus integer, _purchased integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _before jsonb;
  _after  jsonb;
  _bal_after jsonb;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;

  SELECT to_jsonb(us.*) INTO _before FROM public.user_subscriptions us WHERE us.user_id = _user_id;

  -- Update cap configuration
  INSERT INTO public.user_subscriptions (
    user_id, daily_credits, monthly_credits, bonus_credits, purchased_credits,
    daily_credits_used, monthly_credits_used, daily_credits_reset_at
  )
  VALUES (
    _user_id, GREATEST(_daily,0), GREATEST(_monthly,0), GREATEST(_bonus,0), GREATEST(_purchased,0),
    0, 0, now()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    daily_credits        = GREATEST(_daily,0),
    monthly_credits      = GREATEST(_monthly,0),
    bonus_credits        = GREATEST(_bonus,0),
    purchased_credits    = GREATEST(_purchased,0),
    daily_credits_used   = 0,
    monthly_credits_used = 0,
    daily_credits_reset_at = now(),
    updated_at           = now();

  -- Update LIVE wallet so changes show up in the app immediately
  INSERT INTO public.user_credit_balances (
    user_id, daily_credits, monthly_credits, bonus_credits, topup_credits,
    daily_credit_date, monthly_period_key, updated_at
  )
  VALUES (
    _user_id, GREATEST(_daily,0), GREATEST(_monthly,0), GREATEST(_bonus,0), GREATEST(_purchased,0),
    CURRENT_DATE, to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM'), now()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    daily_credits      = GREATEST(_daily,0),
    monthly_credits    = GREATEST(_monthly,0),
    bonus_credits      = GREATEST(_bonus,0),
    topup_credits      = GREATEST(_purchased,0),
    daily_credit_date  = CURRENT_DATE,
    monthly_period_key = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM'),
    updated_at         = now();

  SELECT to_jsonb(us.*) INTO _after FROM public.user_subscriptions us WHERE us.user_id = _user_id;
  SELECT to_jsonb(b.*)  INTO _bal_after FROM public.user_credit_balances b WHERE b.user_id = _user_id;

  PERFORM public.write_admin_audit('set_credits', 'user', _user_id::text,
    jsonb_build_object(
      'daily', _daily, 'monthly', _monthly, 'bonus', _bonus, 'purchased', _purchased,
      'before', _before, 'after', _after, 'balance_after', _bal_after
    ));

  RETURN jsonb_build_object('ok', true, 'after', _after, 'balance', _bal_after);
END;
$function$;
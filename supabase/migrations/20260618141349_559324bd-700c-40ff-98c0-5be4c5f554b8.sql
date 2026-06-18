CREATE OR REPLACE FUNCTION public.admin_grant_credits(_user_id uuid, _amount integer, _reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _balance public.user_credit_balances%ROWTYPE;
  _remaining integer;
  _from_daily integer := 0;
  _from_monthly integer := 0;
  _from_bonus integer := 0;
  _from_topup integer := 0;
  _active_bonus integer;
  _total integer;
BEGIN
  PERFORM public.assert_permission('credits.grant');
  IF _amount = 0 THEN RAISE EXCEPTION 'amount must be non-zero'; END IF;

  PERFORM public.ensure_credit_balance(_user_id);
  PERFORM pg_advisory_xact_lock(public._uuid_advisory_key(_user_id));

  IF _amount > 0 THEN
    UPDATE public.user_credit_balances
    SET bonus_credits = CASE
          WHEN bonus_expires_at IS NOT NULL AND bonus_expires_at <= now() THEN _amount
          ELSE bonus_credits + _amount
        END,
        bonus_expires_at = CASE
          WHEN bonus_expires_at IS NULL OR bonus_expires_at <= now() THEN now() + interval '365 days'
          ELSE bonus_expires_at
        END,
        updated_at = now()
    WHERE user_id = _user_id;
  ELSE
    SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id FOR UPDATE;
    _active_bonus := CASE
      WHEN _balance.bonus_expires_at IS NULL OR _balance.bonus_expires_at > now() THEN _balance.bonus_credits
      ELSE 0
    END;
    IF (_balance.daily_credits + _balance.monthly_credits + _active_bonus + _balance.topup_credits) < abs(_amount) THEN
      RAISE EXCEPTION 'insufficient credits';
    END IF;
    _remaining := abs(_amount);
    _from_bonus := LEAST(_active_bonus, _remaining); _remaining := _remaining - _from_bonus;
    _from_daily := LEAST(_balance.daily_credits, _remaining); _remaining := _remaining - _from_daily;
    _from_monthly := LEAST(_balance.monthly_credits, _remaining); _remaining := _remaining - _from_monthly;
    _from_topup := LEAST(_balance.topup_credits, _remaining);
    UPDATE public.user_credit_balances
    SET bonus_credits = CASE WHEN bonus_expires_at IS NULL OR bonus_expires_at > now() THEN bonus_credits - _from_bonus ELSE bonus_credits END,
        daily_credits = daily_credits - _from_daily,
        monthly_credits = monthly_credits - _from_monthly,
        topup_credits = topup_credits - _from_topup,
        updated_at = now()
    WHERE user_id = _user_id;
  END IF;

  SELECT * INTO _balance FROM public.user_credit_balances WHERE user_id = _user_id;
  _active_bonus := CASE WHEN _balance.bonus_expires_at IS NULL OR _balance.bonus_expires_at > now() THEN _balance.bonus_credits ELSE 0 END;
  _total := _balance.daily_credits + _balance.monthly_credits + _active_bonus + _balance.topup_credits;

  INSERT INTO public.admin_audit_logs (actor_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(), 'grant_credits', 'user', _user_id::text,
    jsonb_build_object('amount', _amount, 'reason', _reason, 'balance_after', _total, 'source', 'user_credit_balances'));

  PERFORM public.sync_legacy_credit_balance(_user_id);
  RETURN jsonb_build_object('ok', true, 'balance', jsonb_build_object(
    'daily', _balance.daily_credits, 'monthly', _balance.monthly_credits,
    'bonus', _active_bonus, 'topup', _balance.topup_credits, 'total', _total));
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_credits(_user_id uuid, _daily integer, _monthly integer, _bonus integer, _purchased integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _before jsonb; _after jsonb;
  _bal_before public.user_credit_balances%ROWTYPE;
  _bal_after  public.user_credit_balances%ROWTYPE;
  _active_bonus integer; _total integer;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
  PERFORM public.ensure_credit_balance(_user_id);
  PERFORM pg_advisory_xact_lock(public._uuid_advisory_key(_user_id));
  SELECT to_jsonb(us.*) INTO _before FROM public.user_subscriptions us WHERE us.user_id = _user_id;
  SELECT * INTO _bal_before FROM public.user_credit_balances WHERE user_id = _user_id;

  INSERT INTO public.user_subscriptions (
    user_id, daily_credits, monthly_credits, bonus_credits, purchased_credits,
    daily_credits_used, monthly_credits_used, daily_credits_reset_at)
  VALUES (_user_id, GREATEST(_daily,0), GREATEST(_monthly,0), GREATEST(_bonus,0), GREATEST(_purchased,0), 0, 0, now())
  ON CONFLICT (user_id) DO UPDATE SET
    daily_credits = GREATEST(_daily,0), monthly_credits = GREATEST(_monthly,0),
    bonus_credits = GREATEST(_bonus,0), purchased_credits = GREATEST(_purchased,0),
    daily_credits_used = 0, monthly_credits_used = 0, daily_credits_reset_at = now();

  UPDATE public.user_credit_balances
  SET daily_credits = GREATEST(_daily, 0),
      monthly_credits = GREATEST(_monthly, 0),
      bonus_credits = GREATEST(_bonus, 0),
      topup_credits = GREATEST(_purchased, 0),
      bonus_expires_at = CASE
        WHEN GREATEST(_bonus, 0) > 0 AND (bonus_expires_at IS NULL OR bonus_expires_at <= now())
          THEN now() + interval '365 days'
        ELSE bonus_expires_at
      END,
      updated_at = now()
  WHERE user_id = _user_id;

  SELECT * INTO _bal_after FROM public.user_credit_balances WHERE user_id = _user_id;
  _active_bonus := CASE WHEN _bal_after.bonus_expires_at IS NULL OR _bal_after.bonus_expires_at > now() THEN _bal_after.bonus_credits ELSE 0 END;
  _total := _bal_after.daily_credits + _bal_after.monthly_credits + _active_bonus + _bal_after.topup_credits;

  SELECT to_jsonb(us.*) INTO _after FROM public.user_subscriptions us WHERE us.user_id = _user_id;
  INSERT INTO public.admin_audit_logs (actor_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(), 'set_credits', 'user', _user_id::text,
    jsonb_build_object('before_subscription', _before, 'after_subscription', _after,
      'balance_after', jsonb_build_object('daily', _bal_after.daily_credits, 'monthly', _bal_after.monthly_credits, 'bonus', _active_bonus, 'topup', _bal_after.topup_credits, 'total', _total)));

  PERFORM public.sync_legacy_credit_balance(_user_id);
  RETURN jsonb_build_object('ok', true, 'balance', jsonb_build_object(
    'daily', _bal_after.daily_credits, 'monthly', _bal_after.monthly_credits,
    'bonus', _active_bonus, 'topup', _bal_after.topup_credits, 'total', _total));
END;
$function$;
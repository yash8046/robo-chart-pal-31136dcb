CREATE OR REPLACE FUNCTION public.admin_set_credits(_user_id uuid, _daily integer, _monthly integer, _bonus integer, _purchased integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _before jsonb;
  _after  jsonb;
  _bal_before public.user_credit_balances%ROWTYPE;
  _bal_after  public.user_credit_balances%ROWTYPE;
  _active_bonus integer;
  _total integer;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;

  PERFORM public.ensure_credit_balance(_user_id);
  PERFORM pg_advisory_xact_lock(public._uuid_advisory_key(_user_id));

  SELECT to_jsonb(us.*) INTO _before FROM public.user_subscriptions us WHERE us.user_id = _user_id;
  SELECT * INTO _bal_before FROM public.user_credit_balances WHERE user_id = _user_id;

  -- Update legacy cap configuration in user_subscriptions (kept for backward compat)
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
    daily_credits_reset_at = now();

  -- Update authoritative balance table (user_credit_balances)
  UPDATE public.user_credit_balances
  SET daily_credits   = GREATEST(_daily, 0),
      monthly_credits = GREATEST(_monthly, 0),
      bonus_credits   = GREATEST(_bonus, 0),
      topup_credits   = GREATEST(_purchased, 0),
      bonus_expires_at = CASE
        WHEN GREATEST(_bonus, 0) > 0 THEN COALESCE(bonus_expires_at, now() + interval '365 days')
        ELSE bonus_expires_at
      END,
      updated_at = now()
  WHERE user_id = _user_id;

  SELECT * INTO _bal_after FROM public.user_credit_balances WHERE user_id = _user_id;
  _active_bonus := CASE
    WHEN _bal_after.bonus_expires_at IS NULL OR _bal_after.bonus_expires_at > now() THEN _bal_after.bonus_credits
    ELSE 0
  END;
  _total := _bal_after.daily_credits + _bal_after.monthly_credits + _active_bonus + _bal_after.topup_credits;

  -- Write a ledger entry summarising the admin change so reconciliation shows it
  INSERT INTO public.credit_ledger(user_id, delta, bucket, kind, source, reference_id, idempotency_key, metadata, balance_after)
  VALUES (
    _user_id,
    _total - COALESCE(_bal_before.daily_credits,0) - COALESCE(_bal_before.monthly_credits,0) - COALESCE(_bal_before.bonus_credits,0) - COALESCE(_bal_before.topup_credits,0),
    'bonus',
    'admin_set',
    'admin_set_credits',
    'admin_set:' || _user_id::text || ':' || extract(epoch from now())::bigint::text,
    'admin_set:' || _user_id::text || ':' || extract(epoch from now())::bigint::text,
    jsonb_build_object('daily', _bal_after.daily_credits, 'monthly', _bal_after.monthly_credits, 'bonus', _bal_after.bonus_credits, 'topup', _bal_after.topup_credits),
    _total
  );

  SELECT to_jsonb(us.*) INTO _after FROM public.user_subscriptions us WHERE us.user_id = _user_id;

  INSERT INTO public.admin_audit_logs (actor_id, action, target_type, target_id, metadata)
  VALUES (
    auth.uid(), 'set_credits', 'user', _user_id::text,
    jsonb_build_object('before_subscription', _before, 'after_subscription', _after, 'balance_after', jsonb_build_object('daily', _bal_after.daily_credits, 'monthly', _bal_after.monthly_credits, 'bonus', _active_bonus, 'topup', _bal_after.topup_credits, 'total', _total))
  );

  PERFORM public.sync_legacy_credit_balance(_user_id);

  RETURN jsonb_build_object(
    'ok', true,
    'balance', jsonb_build_object(
      'daily', _bal_after.daily_credits,
      'monthly', _bal_after.monthly_credits,
      'bonus', _active_bonus,
      'topup', _bal_after.topup_credits,
      'total', _total
    )
  );
END;
$function$;
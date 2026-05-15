CREATE OR REPLACE FUNCTION public.admin_set_credits(_user_id uuid, _daily integer, _monthly integer, _bonus integer, _purchased integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _before jsonb;
  _after  jsonb;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;

  SELECT to_jsonb(us.*) INTO _before FROM public.user_subscriptions us WHERE us.user_id = _user_id;

  INSERT INTO public.user_subscriptions (
    user_id, daily_credits, monthly_credits, bonus_credits, purchased_credits,
    daily_credits_used, monthly_credits_used, daily_credits_reset_at
  )
  VALUES (
    _user_id, _daily, _monthly, _bonus, _purchased,
    0, 0, now()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    daily_credits        = EXCLUDED.daily_credits,
    monthly_credits      = EXCLUDED.monthly_credits,
    bonus_credits        = EXCLUDED.bonus_credits,
    purchased_credits    = EXCLUDED.purchased_credits,
    daily_credits_used   = 0,
    monthly_credits_used = 0,
    daily_credits_reset_at = now(),
    updated_at           = now();

  SELECT to_jsonb(us.*) INTO _after FROM public.user_subscriptions us WHERE us.user_id = _user_id;

  PERFORM public.write_admin_audit('set_credits', 'user', _user_id::text,
    jsonb_build_object(
      'daily', _daily, 'monthly', _monthly, 'bonus', _bonus, 'purchased', _purchased,
      'before', _before, 'after', _after
    ));

  RETURN jsonb_build_object('ok', true, 'after', _after);
END;
$function$;
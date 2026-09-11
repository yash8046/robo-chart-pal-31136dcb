CREATE OR REPLACE FUNCTION public.ensure_user_account(
  _user_id uuid,
  _email text,
  _full_name text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (_user_id, _email, COALESCE(_full_name, ''))
  ON CONFLICT (id) DO UPDATE
    SET email = COALESCE(public.profiles.email, EXCLUDED.email),
        full_name = CASE
          WHEN COALESCE(public.profiles.full_name, '') = '' AND COALESCE(EXCLUDED.full_name, '') <> ''
            THEN EXCLUDED.full_name
          ELSE public.profiles.full_name
        END;

  INSERT INTO public.portfolio_balance (market, balance, initial_balance, currency, user_id)
  VALUES ('stock', 10000000, 10000000, 'INR', _user_id)
  ON CONFLICT (user_id, market) DO NOTHING;

  INSERT INTO public.user_credits (user_id, credits)
  VALUES (_user_id, 10)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.user_subscriptions (user_id, plan, daily_credits, bonus_credits, bonus_credits_expiry)
  VALUES (_user_id, 'starter', 0, 10, now() + interval '30 days')
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.user_levels (user_id, xp, level, tag)
  VALUES (_user_id, 0, 1, 'Beginner')
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.notification_preferences (user_id)
  VALUES (_user_id)
  ON CONFLICT (user_id) DO NOTHING;
END;
$function$;

REVOKE ALL ON FUNCTION public.ensure_user_account(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_user_account(uuid, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.ensure_my_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  _user_id uuid := auth.uid();
  _email text;
  _full_name text;
BEGIN
  IF _user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT u.email,
         COALESCE(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', '')
    INTO _email, _full_name
    FROM auth.users u
   WHERE u.id = _user_id;

  PERFORM public.ensure_user_account(_user_id, _email, _full_name);
END;
$function$;

REVOKE ALL ON FUNCTION public.ensure_my_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_my_account() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  PERFORM public.ensure_user_account(
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', '')
  );
  RETURN NEW;
END;
$function$;
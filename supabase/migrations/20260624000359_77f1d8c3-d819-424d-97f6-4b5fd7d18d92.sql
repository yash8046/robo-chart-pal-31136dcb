
CREATE OR REPLACE FUNCTION public.sync_legacy_credit_balance(_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _b public.user_credit_balances%ROWTYPE;
  _active_bonus integer;
  _total integer;
  _sub_daily integer;
  _sub_monthly integer;
BEGIN
  PERFORM set_config('app.skip_legacy_sync', 'on', true);
  PERFORM set_config('app.system_downgrade', 'on', true);
  SELECT * INTO _b FROM public.user_credit_balances WHERE user_id = _user_id;
  IF NOT FOUND THEN RETURN; END IF;
  _active_bonus := CASE WHEN _b.bonus_expires_at IS NULL OR _b.bonus_expires_at > now() THEN _b.bonus_credits ELSE 0 END;
  _total := _b.daily_credits + _b.monthly_credits + _active_bonus + _b.topup_credits;

  INSERT INTO public.user_credits (user_id, credits, updated_at)
  VALUES (_user_id, _total, now())
  ON CONFLICT (user_id) DO UPDATE SET credits = EXCLUDED.credits, updated_at = now();

  SELECT daily_credits, monthly_credits INTO _sub_daily, _sub_monthly
  FROM public.user_subscriptions WHERE user_id = _user_id;

  UPDATE public.user_subscriptions
  SET bonus_credits         = _active_bonus,
      bonus_credits_expiry  = _b.bonus_expires_at,
      purchased_credits     = _b.topup_credits,
      daily_credits_used    = GREATEST(0, COALESCE(_sub_daily, 0)   - _b.daily_credits),
      monthly_credits_used  = GREATEST(0, COALESCE(_sub_monthly, 0) - _b.monthly_credits),
      updated_at = now()
  WHERE user_id = _user_id;
END;
$function$;

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT user_id FROM public.user_credit_balances LOOP
    PERFORM public.sync_legacy_credit_balance(r.user_id);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.admin_user_detail(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE result jsonb;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;

  SELECT jsonb_build_object(
    'user', jsonb_build_object(
      'id', u.id, 'email', u.email, 'created_at', u.created_at, 'last_sign_in_at', u.last_sign_in_at,
      'full_name', p.full_name, 'avatar_preset', p.avatar_preset
    ),
    'profile', jsonb_build_object(
      'country', p.country,
      'contact_number', p.contact_number,
      'gender', p.gender,
      'age', p.age,
      'preferred_language', p.preferred_language,
      'theme_preference', p.theme_preference,
      'user_region', p.user_region,
      'display_currency', p.display_currency,
      'region_chosen_at', p.region_chosen_at,
      'notification_markets', COALESCE(p.notification_markets, ARRAY[]::text[]),
      'notification_timezone', p.notification_timezone,
      'onboarding_completed', p.onboarding_completed,
      'onboarding_completed_at', p.onboarding_completed_at
    ),
    'subscription', to_jsonb(s.*),
    'entitlement', to_jsonb(e.*),
    'ban', to_jsonb(b.*),
    'roles', COALESCE((SELECT jsonb_agg(role) FROM public.user_roles WHERE user_id = u.id), '[]'::jsonb),
    'stats', jsonb_build_object(
      'trades', (SELECT count(*) FROM public.paper_trades WHERE user_id = u.id),
      'positions', (SELECT count(*) FROM public.paper_positions WHERE user_id = u.id),
      'open_orders', (SELECT count(*) FROM public.limit_orders WHERE user_id = u.id AND status IN ('pending','open','executing')),
      'realized_pnl', (SELECT COALESCE(sum(pnl), 0) FROM public.paper_trades WHERE user_id = u.id),
      'unrealized_pnl', (SELECT COALESCE(sum((current_price - entry_price) * quantity), 0) FROM public.paper_positions WHERE user_id = u.id),
      'total_pnl', (
        (SELECT COALESCE(sum(pnl), 0) FROM public.paper_trades WHERE user_id = u.id)
        + (SELECT COALESCE(sum((current_price - entry_price) * quantity), 0) FROM public.paper_positions WHERE user_id = u.id)
      ),
      'total_volume', (SELECT COALESCE(sum(total), 0) FROM public.paper_trades WHERE user_id = u.id),
      'winning_trades', (SELECT count(*) FROM public.paper_trades WHERE user_id = u.id AND pnl > 0),
      'losing_trades', (SELECT count(*) FROM public.paper_trades WHERE user_id = u.id AND pnl < 0)
    ),
    'gamification', jsonb_build_object(
      'xp', COALESCE((SELECT xp FROM public.user_levels WHERE user_id = u.id), 0),
      'level', COALESCE((SELECT level FROM public.user_levels WHERE user_id = u.id), 1),
      'tag', COALESCE((SELECT tag FROM public.user_levels WHERE user_id = u.id), 'Novice'),
      'achievements_unlocked', (SELECT count(*) FROM public.user_achievements WHERE user_id = u.id),
      'achievement_ids', COALESCE((SELECT jsonb_agg(achievement_id ORDER BY unlocked_at DESC) FROM public.user_achievements WHERE user_id = u.id), '[]'::jsonb),
      'current_streak', COALESCE((SELECT current_streak FROM public.user_streaks WHERE user_id = u.id), 0),
      'longest_streak', COALESCE((SELECT longest_streak FROM public.user_streaks WHERE user_id = u.id), 0),
      'last_login_date', (SELECT last_login_date FROM public.user_streaks WHERE user_id = u.id)
    )
  ) INTO result
  FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    LEFT JOIN public.user_subscriptions s ON s.user_id = u.id
    LEFT JOIN public.user_entitlements e ON e.user_id = u.id
    LEFT JOIN public.user_bans b ON b.user_id = u.id
  WHERE u.id = _user_id;

  RETURN result;
END;
$function$;

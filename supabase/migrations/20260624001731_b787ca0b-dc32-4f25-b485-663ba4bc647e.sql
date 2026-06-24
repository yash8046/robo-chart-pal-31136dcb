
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
      'country', p.country, 'contact_number', p.contact_number, 'gender', p.gender, 'age', p.age,
      'preferred_language', p.preferred_language, 'theme_preference', p.theme_preference,
      'user_region', p.user_region, 'display_currency', p.display_currency,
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
      'regular_trades', (SELECT count(*) FROM public.paper_trades WHERE user_id = u.id AND (mode IS NULL OR mode <> 'sip')),
      'sip_mode_trades', (SELECT count(*) FROM public.paper_trades WHERE user_id = u.id AND mode = 'sip'),
      'sip_transactions', (SELECT count(*) FROM public.sip_transactions WHERE user_id = u.id AND status = 'success'),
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

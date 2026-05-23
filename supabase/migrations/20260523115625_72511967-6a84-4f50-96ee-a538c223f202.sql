CREATE OR REPLACE FUNCTION public.admin_list_users(_search text DEFAULT NULL, _limit integer DEFAULT 50, _offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE total_count int; rows jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.users');
  SELECT count(*) INTO total_count FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
  WHERE _search IS NULL OR u.email ILIKE '%'||_search||'%' OR p.full_name ILIKE '%'||_search||'%';
  SELECT COALESCE(jsonb_agg(to_jsonb(t)),'[]'::jsonb) INTO rows FROM (
    SELECT u.id, u.email, u.created_at, u.last_sign_in_at, p.full_name, p.avatar_preset,
      COALESCE(b.user_id IS NOT NULL,false) AS is_banned, b.reason AS ban_reason,
      COALESCE(NULLIF(s.plan, 'free'), 'starter') AS plan,
      s.billing_cycle_end AS plan_expires_at,
      COALESCE(s.daily_credits + s.monthly_credits + s.bonus_credits + s.purchased_credits, 0) AS total_credits,
      (SELECT count(*) FROM public.paper_trades pt WHERE pt.user_id = u.id) AS trade_count,
      (SELECT count(*) FROM public.paper_positions pp WHERE pp.user_id = u.id) AS open_positions
    FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    LEFT JOIN public.user_bans b ON b.user_id = u.id
    LEFT JOIN public.user_subscriptions s ON s.user_id = u.id
    WHERE _search IS NULL OR u.email ILIKE '%'||_search||'%' OR p.full_name ILIKE '%'||_search||'%'
    ORDER BY u.created_at DESC
    LIMIT least(_limit,5000) OFFSET greatest(_offset,0)
  ) t;
  RETURN jsonb_build_object('rows', rows, 'total', total_count);
END $$;

CREATE OR REPLACE FUNCTION public.admin_plan_breakdown()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE result jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.users');
  SELECT jsonb_build_object(
    'starter', COALESCE((SELECT count(*) FROM public.user_subscriptions WHERE plan IN ('starter','free')), 0),
    'free', COALESCE((SELECT count(*) FROM public.user_subscriptions WHERE plan IN ('starter','free')), 0),
    'starter_plus', COALESCE((SELECT count(*) FROM public.user_subscriptions WHERE plan='starter_plus' AND (billing_cycle_end IS NULL OR billing_cycle_end > now())), 0),
    'trader', COALESCE((SELECT count(*) FROM public.user_subscriptions WHERE plan='trader' AND (billing_cycle_end IS NULL OR billing_cycle_end > now())), 0),
    'pro', COALESCE((SELECT count(*) FROM public.user_subscriptions WHERE plan='pro' AND (billing_cycle_end IS NULL OR billing_cycle_end > now())), 0),
    'paid_total', COALESCE((SELECT count(*) FROM public.user_subscriptions WHERE plan IN ('starter_plus','trader','pro') AND (billing_cycle_end IS NULL OR billing_cycle_end > now())), 0),
    'expired_paid', COALESCE((SELECT count(*) FROM public.user_subscriptions WHERE plan IN ('starter_plus','trader','pro') AND billing_cycle_end IS NOT NULL AND billing_cycle_end <= now()), 0),
    'expiring_7d', COALESCE((SELECT count(*) FROM public.user_subscriptions WHERE plan IN ('starter_plus','trader','pro') AND billing_cycle_end IS NOT NULL AND billing_cycle_end > now() AND billing_cycle_end <= now() + interval '7 days'), 0)
  ) INTO result;
  RETURN result;
END $$;

GRANT EXECUTE ON FUNCTION public.admin_list_users(text, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_plan_breakdown() TO authenticated;
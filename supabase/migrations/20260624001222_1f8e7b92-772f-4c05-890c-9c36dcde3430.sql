
CREATE OR REPLACE FUNCTION public.admin_list_users(_search text DEFAULT NULL::text, _limit integer DEFAULT 50, _offset integer DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE total_count int; rows jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.users');
  SELECT count(*) INTO total_count FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
  WHERE _search IS NULL OR u.email ILIKE '%'||_search||'%' OR p.full_name ILIKE '%'||_search||'%';
  SELECT COALESCE(jsonb_agg(to_jsonb(t)),'[]'::jsonb) INTO rows FROM (
    SELECT u.id, u.email, u.created_at, u.last_sign_in_at, p.full_name, p.avatar_preset,
      COALESCE(b.user_id IS NOT NULL,false) AS is_banned, b.reason AS ban_reason,
      CASE
        WHEN s.plan IN ('starter_plus','trader','pro')
             AND s.billing_cycle_end IS NOT NULL
             AND s.billing_cycle_end <= now()
          THEN 'starter'
        ELSE COALESCE(NULLIF(s.plan, 'free'), 'starter')
      END AS plan,
      s.billing_cycle_end AS plan_expires_at,
      COALESCE(
        CASE
          WHEN s.plan IN ('starter_plus','trader','pro')
               AND s.billing_cycle_end IS NOT NULL
               AND s.billing_cycle_end <= now()
            THEN s.bonus_credits + s.purchased_credits
          ELSE GREATEST(0, s.daily_credits - COALESCE(s.daily_credits_used, 0))
             + GREATEST(0, s.monthly_credits - COALESCE(s.monthly_credits_used, 0))
             + s.bonus_credits
             + s.purchased_credits
        END, 0
      ) AS total_credits,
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
END $function$;

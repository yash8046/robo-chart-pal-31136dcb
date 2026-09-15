CREATE OR REPLACE FUNCTION public.admin_list_users(_search text DEFAULT NULL, _limit integer DEFAULT 50, _offset integer DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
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
        GREATEST(0, cb.daily_credits)
        + GREATEST(0, cb.monthly_credits)
        + GREATEST(0, cb.topup_credits)
        + CASE
            WHEN cb.bonus_expires_at IS NULL OR cb.bonus_expires_at > now()
              THEN GREATEST(0, cb.bonus_credits)
            ELSE 0
          END,
        0
      ) AS total_credits,
      (SELECT count(*) FROM public.paper_trades pt WHERE pt.user_id = u.id) AS trade_count,
      (SELECT count(*) FROM public.paper_positions pp WHERE pp.user_id = u.id) AS open_positions
    FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    LEFT JOIN public.user_bans b ON b.user_id = u.id
    LEFT JOIN public.user_subscriptions s ON s.user_id = u.id
    LEFT JOIN public.user_credit_balances cb ON cb.user_id = u.id
    WHERE _search IS NULL OR u.email ILIKE '%'||_search||'%' OR p.full_name ILIKE '%'||_search||'%'
    ORDER BY u.created_at DESC
    LIMIT least(_limit,5000) OFFSET greatest(_offset,0)
  ) t;
  RETURN jsonb_build_object('rows', rows, 'total', total_count);
END
$fn$;
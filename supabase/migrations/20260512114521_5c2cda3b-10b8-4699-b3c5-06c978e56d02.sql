CREATE OR REPLACE FUNCTION public.admin_list_users(_search text DEFAULT NULL, _limit int DEFAULT 50, _offset int DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  total_count int;
  rows jsonb;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;

  SELECT count(*) INTO total_count FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
  WHERE _search IS NULL OR u.email ILIKE '%' || _search || '%' OR p.full_name ILIKE '%' || _search || '%';

  SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO rows FROM (
    SELECT
      u.id,
      u.email,
      u.created_at,
      u.last_sign_in_at,
      p.full_name,
      p.avatar_preset,
      COALESCE(b.user_id IS NOT NULL, false) AS is_banned,
      b.reason AS ban_reason,
      COALESCE(s.plan, 'free') AS plan,
      COALESCE(s.daily_credits + s.monthly_credits + s.bonus_credits + s.purchased_credits, 0) AS total_credits,
      (SELECT count(*) FROM public.paper_trades pt WHERE pt.user_id = u.id) AS trade_count,
      (SELECT count(*) FROM public.paper_positions pp WHERE pp.user_id = u.id) AS open_positions,
      EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = u.id) AS is_admin_user
    FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    LEFT JOIN public.user_bans b ON b.user_id = u.id
    LEFT JOIN public.user_subscriptions s ON s.user_id = u.id
    WHERE _search IS NULL OR u.email ILIKE '%' || _search || '%' OR p.full_name ILIKE '%' || _search || '%'
    ORDER BY u.created_at DESC
    LIMIT _limit OFFSET _offset
  ) t;

  RETURN jsonb_build_object('total', total_count, 'users', rows);
END;
$$;
-- Admin credits summary
CREATE OR REPLACE FUNCTION public.admin_credits_summary()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE result jsonb;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
  SELECT jsonb_build_object(
    'total_users', (SELECT count(*) FROM public.user_subscriptions),
    'total_daily', COALESCE((SELECT sum(daily_credits) FROM public.user_subscriptions), 0),
    'total_monthly', COALESCE((SELECT sum(monthly_credits) FROM public.user_subscriptions), 0),
    'total_bonus', COALESCE((SELECT sum(bonus_credits) FROM public.user_subscriptions), 0),
    'total_purchased', COALESCE((SELECT sum(purchased_credits) FROM public.user_subscriptions), 0),
    'used_today', COALESCE((SELECT sum(daily_credits_used) FROM public.user_subscriptions), 0),
    'used_month', COALESCE((SELECT sum(monthly_credits_used) FROM public.user_subscriptions), 0),
    'plans', (
      SELECT COALESCE(jsonb_agg(to_jsonb(p)), '[]'::jsonb) FROM (
        SELECT plan, count(*) as users FROM public.user_subscriptions GROUP BY plan ORDER BY count(*) DESC
      ) p
    )
  ) INTO result;
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_top_credit_users(_limit int DEFAULT 25)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE result jsonb;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO result FROM (
    SELECT u.id, u.email, p.full_name, s.plan,
      (s.daily_credits + s.monthly_credits + s.bonus_credits + s.purchased_credits) AS total_credits,
      (s.daily_credits_used + s.monthly_credits_used) AS used
    FROM public.user_subscriptions s
    JOIN auth.users u ON u.id = s.user_id
    LEFT JOIN public.profiles p ON p.id = s.user_id
    ORDER BY (s.daily_credits + s.monthly_credits + s.bonus_credits + s.purchased_credits) DESC
    LIMIT _limit
  ) t;
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_grant_credits(_user_id uuid, _amount int, _reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF _amount = 0 THEN RAISE EXCEPTION 'amount must be non-zero'; END IF;

  INSERT INTO public.user_subscriptions (user_id, bonus_credits)
  VALUES (_user_id, GREATEST(_amount, 0))
  ON CONFLICT (user_id) DO UPDATE SET bonus_credits = GREATEST(public.user_subscriptions.bonus_credits + _amount, 0), updated_at = now();

  INSERT INTO public.admin_audit_logs (actor_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(), 'grant_credits', 'user', _user_id::text, jsonb_build_object('amount', _amount, 'reason', _reason));

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- Admin revenue summary (uses purchases table)
CREATE OR REPLACE FUNCTION public.admin_revenue_summary()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE result jsonb;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
  SELECT jsonb_build_object(
    'total_revenue', COALESCE((SELECT sum(paid_amount) FROM public.purchases WHERE status = 'verified'), 0),
    'revenue_30d', COALESCE((SELECT sum(paid_amount) FROM public.purchases WHERE status = 'verified' AND purchase_time > now() - interval '30 days'), 0),
    'revenue_7d', COALESCE((SELECT sum(paid_amount) FROM public.purchases WHERE status = 'verified' AND purchase_time > now() - interval '7 days'), 0),
    'total_orders', (SELECT count(*) FROM public.purchases WHERE status = 'verified'),
    'paying_users', (SELECT count(DISTINCT user_id) FROM public.purchases WHERE status = 'verified'),
    'by_product', (
      SELECT COALESCE(jsonb_agg(to_jsonb(p)), '[]'::jsonb) FROM (
        SELECT product_id, type, count(*) as orders, sum(paid_amount) as revenue
        FROM public.purchases WHERE status = 'verified'
        GROUP BY product_id, type ORDER BY sum(paid_amount) DESC NULLS LAST LIMIT 20
      ) p
    ),
    'plans', (
      SELECT COALESCE(jsonb_agg(to_jsonb(pl)), '[]'::jsonb) FROM (
        SELECT plan, count(*) as users FROM public.user_subscriptions GROUP BY plan ORDER BY count(*) DESC
      ) pl
    )
  ) INTO result;
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_recent_purchases(_limit int DEFAULT 50)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE result jsonb;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO result FROM (
    SELECT p.id, p.user_id, u.email, p.product_id, p.type, p.paid_amount, p.amount, p.status, p.purchase_time, p.order_id
    FROM public.purchases p
    LEFT JOIN auth.users u ON u.id = p.user_id
    ORDER BY p.purchase_time DESC NULLS LAST
    LIMIT _limit
  ) t;
  RETURN result;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_credits_summary() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_top_credit_users(int) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_grant_credits(uuid, int, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_revenue_summary() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_recent_purchases(int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_credits_summary() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_top_credit_users(int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_grant_credits(uuid, int, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_revenue_summary() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_recent_purchases(int) TO authenticated;
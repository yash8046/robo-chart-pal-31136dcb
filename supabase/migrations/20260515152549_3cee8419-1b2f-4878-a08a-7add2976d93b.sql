CREATE OR REPLACE FUNCTION public.admin_revenue_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  result jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.revenue');

  WITH priced_purchases AS (
    SELECT
      p.*,
      COALESCE(NULLIF(p.paid_amount, 0),
        CASE p.product_id
          WHEN 'credits_25' THEN 49::numeric
          WHEN 'credits_60' THEN 99::numeric
          WHEN 'credits_150' THEN 199::numeric
          WHEN 'algo_99' THEN 99::numeric
          WHEN 'algo_299' THEN 299::numeric
          WHEN 'algo_499' THEN 499::numeric
          ELSE 0::numeric
        END
      ) AS revenue_amount,
      COALESCE((p.raw_response->>'credits_added')::integer, 0) AS credits_added,
      CASE
        WHEN p.raw_response->>'provider' = 'razorpay' THEN 'razorpay'
        WHEN p.purchase_token IS NOT NULL THEN 'google_play'
        ELSE 'razorpay'
      END AS provider
    FROM public.purchases p
  ), confirmed_purchases AS (
    SELECT *
    FROM priced_purchases
    WHERE status IN ('verified', 'credited')
       OR (status = 'credited_pending_verification' AND credits_added > 0)
  ), pending_purchases AS (
    SELECT *
    FROM priced_purchases
    WHERE status IN ('pending_verification', 'verified_pending_credit')
       OR (status = 'credited_pending_verification' AND credits_added <= 0)
  )
  SELECT jsonb_build_object(
    'total_revenue',   COALESCE((SELECT sum(revenue_amount) FROM confirmed_purchases), 0),
    'revenue_30d',     COALESCE((SELECT sum(revenue_amount) FROM confirmed_purchases WHERE purchase_time > now() - interval '30 days'), 0),
    'revenue_7d',      COALESCE((SELECT sum(revenue_amount) FROM confirmed_purchases WHERE purchase_time > now() - interval '7 days'), 0),
    'pending_revenue', COALESCE((SELECT sum(revenue_amount) FROM pending_purchases), 0),
    'total_orders',    (SELECT count(*) FROM confirmed_purchases),
    'paying_users',    (SELECT count(DISTINCT user_id) FROM confirmed_purchases),
    'by_provider', (
      SELECT COALESCE(jsonb_agg(to_jsonb(pv)), '[]'::jsonb) FROM (
        SELECT provider, count(*) AS orders, COALESCE(sum(revenue_amount), 0) AS revenue
        FROM confirmed_purchases
        GROUP BY provider
        ORDER BY revenue DESC
      ) pv
    ),
    'by_product', (
      SELECT COALESCE(jsonb_agg(to_jsonb(p)), '[]'::jsonb) FROM (
        SELECT product_id, type, count(*) AS orders, COALESCE(sum(revenue_amount), 0) AS revenue
        FROM confirmed_purchases
        GROUP BY product_id, type
        ORDER BY revenue DESC
        LIMIT 20
      ) p
    ),
    'plans', (
      SELECT COALESCE(jsonb_agg(to_jsonb(pl)), '[]'::jsonb) FROM (
        SELECT
          plan,
          count(*) AS users,
          COALESCE(sum(CASE plan
            WHEN 'starter_plus' THEN 99::numeric
            WHEN 'trader' THEN 299::numeric
            WHEN 'pro' THEN 499::numeric
            ELSE 0::numeric
          END), 0) AS monthly_revenue
        FROM public.user_subscriptions
        WHERE plan <> 'starter'
          AND (billing_cycle_end IS NULL OR billing_cycle_end > now())
        GROUP BY plan
        ORDER BY users DESC
      ) pl
    )
  ) INTO result;
  RETURN result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_recent_purchases(_limit integer DEFAULT 50)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  result jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.revenue');
  SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO result FROM (
    SELECT
      p.id,
      p.user_id,
      u.email,
      p.product_id,
      p.type,
      COALESCE(NULLIF(p.paid_amount, 0),
        CASE p.product_id
          WHEN 'credits_25' THEN 49::numeric
          WHEN 'credits_60' THEN 99::numeric
          WHEN 'credits_150' THEN 199::numeric
          WHEN 'algo_99' THEN 99::numeric
          WHEN 'algo_299' THEN 299::numeric
          WHEN 'algo_499' THEN 499::numeric
          ELSE p.paid_amount
        END
      ) AS paid_amount,
      p.amount,
      CASE
        WHEN p.status = 'credited_pending_verification'
          AND COALESCE((p.raw_response->>'credits_added')::integer, 0) > 0
          THEN 'credited'
        ELSE p.status
      END AS status,
      p.purchase_time,
      p.order_id
    FROM public.purchases p
    LEFT JOIN auth.users u ON u.id = p.user_id
    ORDER BY p.purchase_time DESC NULLS LAST
    LIMIT least(_limit, 500)
  ) t;
  RETURN result;
END;
$function$;
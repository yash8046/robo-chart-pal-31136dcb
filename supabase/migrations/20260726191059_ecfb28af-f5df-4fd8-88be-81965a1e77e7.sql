CREATE OR REPLACE FUNCTION public.admin_revenue_summary(_include_test boolean DEFAULT false)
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
      COALESCE(
        NULLIF(p.paid_amount, 0),
        NULLIF(p.amount, 0),
        CASE p.product_id
          WHEN 'credits_25'      THEN 49::numeric
          WHEN 'credits_60'      THEN 99::numeric
          WHEN 'credits_150'     THEN 199::numeric
          WHEN 'algo_99'         THEN 99::numeric
          WHEN 'algo_299'        THEN 299::numeric
          WHEN 'algo_499'        THEN 499::numeric
          WHEN 'algo_99_yearly'  THEN 999::numeric
          WHEN 'algo_299_yearly' THEN 2999::numeric
          WHEN 'algo_499_yearly' THEN 4999::numeric
          WHEN 'base_yearly'     THEN 999::numeric
          WHEN 'pro_yearly'      THEN 2999::numeric
          WHEN 'elite_yearly'    THEN 4999::numeric
          ELSE 0::numeric
        END
      ) AS revenue_amount,
      COALESCE((p.raw_response->>'credits_added')::integer, 0) AS credits_added,
      CASE
        WHEN COALESCE(p.platform, '') IN ('playstore', 'google_play') THEN 'google_play'
        WHEN p.purchase_token IS NOT NULL THEN 'google_play'
        WHEN p.raw_response->>'provider' = 'razorpay' THEN 'razorpay'
        ELSE COALESCE(p.platform, 'razorpay')
      END AS provider_norm,
      (p.is_test = true OR EXISTS (
        SELECT 1 FROM public.purchase_testers pt WHERE pt.user_id = p.user_id
      )) AS is_test_effective
    FROM public.purchases p
  ), scoped AS (
    SELECT * FROM priced_purchases
    WHERE (_include_test OR is_test_effective = false)
  ), confirmed_purchases AS (
    SELECT * FROM scoped
    WHERE status IN ('verified', 'credited', 'credits_granted', 'captured', 'paid', 'completed', 'success', 'succeeded', 'verified_duplicate_credit', 'duplicate_verified')
       OR (status = 'credited_pending_verification' AND credits_added > 0)
  ), pending_purchases AS (
    SELECT * FROM scoped
    WHERE status IN ('pending_verification', 'verified_pending_credit')
       OR (status = 'credited_pending_verification' AND credits_added <= 0)
  ), unlinked_play_revenue AS (
    SELECT
      o.product_id,
      COALESCE(NULLIF(o.product_type, ''), 'subs') AS type,
      COALESCE(o.estimated_amount, 0)::numeric AS revenue_amount,
      COALESCE(o.purchase_time, o.first_seen_at) AS purchase_time,
      'google_play'::text AS provider_norm
    FROM public.orphan_play_purchases o
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.purchases p
      WHERE (o.order_id IS NOT NULL AND p.order_id = o.order_id)
         OR (p.purchase_token = o.purchase_token)
    )
  ), revenue_lines AS (
    SELECT product_id, type, revenue_amount, purchase_time, provider_norm FROM confirmed_purchases
    UNION ALL
    SELECT product_id, type, revenue_amount, purchase_time, provider_norm FROM unlinked_play_revenue
  ), test_only AS (
    SELECT revenue_amount AS amt
    FROM priced_purchases
    WHERE is_test_effective = true
  )
  SELECT jsonb_build_object(
    'include_test',    _include_test,
    'total_revenue',   COALESCE((SELECT sum(revenue_amount) FROM revenue_lines), 0),
    'revenue_30d',     COALESCE((SELECT sum(revenue_amount) FROM revenue_lines WHERE purchase_time > now() - interval '30 days'), 0),
    'revenue_7d',      COALESCE((SELECT sum(revenue_amount) FROM revenue_lines WHERE purchase_time > now() - interval '7 days'), 0),
    'pending_revenue', COALESCE((SELECT sum(revenue_amount) FROM pending_purchases), 0),
    'test_revenue',    COALESCE((SELECT sum(amt) FROM test_only), 0),
    'test_orders',     (SELECT count(*) FROM test_only),
    'verified_count',  (SELECT count(*) FROM scoped WHERE verified_server_side = true),
    'total_orders',    (SELECT count(*) FROM revenue_lines),
    'paying_users',    (SELECT count(DISTINCT user_id) FROM confirmed_purchases),
    'by_provider', (
      SELECT COALESCE(jsonb_agg(to_jsonb(pv)), '[]'::jsonb) FROM (
        SELECT provider_norm AS provider, count(*) AS orders, COALESCE(sum(revenue_amount),0) AS revenue
        FROM revenue_lines GROUP BY provider_norm ORDER BY revenue DESC
      ) pv
    ),
    'by_product', (
      SELECT COALESCE(jsonb_agg(to_jsonb(p)), '[]'::jsonb) FROM (
        SELECT product_id, type, count(*) AS orders, COALESCE(sum(revenue_amount),0) AS revenue
        FROM revenue_lines GROUP BY product_id, type ORDER BY revenue DESC LIMIT 20
      ) p
    ),
    'plans', (
      SELECT COALESCE(jsonb_agg(to_jsonb(pl)), '[]'::jsonb) FROM (
        SELECT plan, count(*) AS users,
          COALESCE(sum(CASE plan
            WHEN 'starter_plus' THEN 99::numeric
            WHEN 'trader'       THEN 299::numeric
            WHEN 'pro'          THEN 499::numeric
            WHEN 'basic'        THEN 99::numeric
            WHEN 'elite'        THEN 499::numeric
            ELSE 0::numeric END), 0) AS monthly_revenue
        FROM public.user_subscriptions us
        WHERE plan <> 'starter'
          AND (_include_test
               OR (is_test = false AND NOT EXISTS (
                    SELECT 1 FROM public.purchase_testers pt WHERE pt.user_id = us.user_id
                  )))
          AND (billing_cycle_end IS NULL OR billing_cycle_end > now())
        GROUP BY plan ORDER BY users DESC
      ) pl
    )
  ) INTO result;
  RETURN result;
END;
$function$;
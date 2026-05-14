-- 1) Backfill paid_amount on purchases from google_play_purchases where missing
UPDATE public.purchases p
SET paid_amount = g.paid_amount
FROM public.google_play_purchases g
WHERE p.purchase_token = g.purchase_token
  AND p.paid_amount IS NULL
  AND g.paid_amount IS NOT NULL;

-- 2) Rewrite admin_revenue_summary to count realized revenue across ALL providers
--    (Google Play + Razorpay) using the statuses actually written by the verifier
--    pipelines: 'credited' (fully confirmed) and 'credited_pending_verification'
--    (user got credits, webhook confirmation pending). Also splits revenue by
--    provider using purchase_token presence (Google Play sets it, Razorpay does not).
CREATE OR REPLACE FUNCTION public.admin_revenue_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE result jsonb;
BEGIN
  PERFORM public.assert_permission('panel.read.revenue');
  SELECT jsonb_build_object(
    'total_revenue',   COALESCE((SELECT sum(paid_amount) FROM public.purchases WHERE status IN ('verified','credited','credited_pending_verification')), 0),
    'revenue_30d',     COALESCE((SELECT sum(paid_amount) FROM public.purchases WHERE status IN ('verified','credited','credited_pending_verification') AND purchase_time > now() - interval '30 days'), 0),
    'revenue_7d',      COALESCE((SELECT sum(paid_amount) FROM public.purchases WHERE status IN ('verified','credited','credited_pending_verification') AND purchase_time > now() - interval '7 days'), 0),
    'pending_revenue', COALESCE((SELECT sum(paid_amount) FROM public.purchases WHERE status = 'credited_pending_verification'), 0),
    'total_orders',    (SELECT count(*) FROM public.purchases WHERE status IN ('verified','credited','credited_pending_verification')),
    'paying_users',    (SELECT count(DISTINCT user_id) FROM public.purchases WHERE status IN ('verified','credited','credited_pending_verification')),
    'by_provider', (
      SELECT COALESCE(jsonb_agg(to_jsonb(pv)), '[]'::jsonb) FROM (
        SELECT
          CASE WHEN purchase_token IS NOT NULL THEN 'google_play' ELSE 'razorpay' END AS provider,
          count(*) AS orders,
          COALESCE(sum(paid_amount), 0) AS revenue
        FROM public.purchases
        WHERE status IN ('verified','credited','credited_pending_verification')
        GROUP BY 1
        ORDER BY revenue DESC
      ) pv
    ),
    'by_product', (
      SELECT COALESCE(jsonb_agg(to_jsonb(p)), '[]'::jsonb) FROM (
        SELECT product_id, type,
          count(*) AS orders,
          COALESCE(sum(paid_amount), 0) AS revenue
        FROM public.purchases
        WHERE status IN ('verified','credited','credited_pending_verification')
        GROUP BY product_id, type
        ORDER BY revenue DESC
        LIMIT 20
      ) p
    ),
    'plans', (
      SELECT COALESCE(jsonb_agg(to_jsonb(pl)), '[]'::jsonb) FROM (
        SELECT plan, count(*) AS users
        FROM public.user_subscriptions
        GROUP BY plan
        ORDER BY users DESC
      ) pl
    )
  ) INTO result;
  RETURN result;
END $function$;
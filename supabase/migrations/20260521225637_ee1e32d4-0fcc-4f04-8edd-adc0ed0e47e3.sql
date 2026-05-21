CREATE OR REPLACE FUNCTION public.get_admin_dashboard_stats()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  result jsonb;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = auth.uid()
      AND role IN ('super_admin','admin','moderator','support','analyst')
  ) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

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
      COALESCE((p.raw_response->>'credits_added')::integer, 0) AS credits_added
    FROM public.purchases p
    WHERE p.is_test = false
  ), confirmed AS (
    SELECT * FROM priced_purchases
    WHERE status IN ('verified','credited')
       OR (status = 'credited_pending_verification' AND credits_added > 0)
  )
  SELECT jsonb_build_object(
    'users', jsonb_build_object(
      'total', (SELECT count(*) FROM auth.users),
      'new_24h', (SELECT count(*) FROM auth.users WHERE created_at > now() - interval '24 hours'),
      'new_7d', (SELECT count(*) FROM auth.users WHERE created_at > now() - interval '7 days'),
      'active_24h', (SELECT count(DISTINCT user_id) FROM public.paper_trades WHERE created_at > now() - interval '24 hours'),
      'active_7d', (SELECT count(DISTINCT user_id) FROM public.paper_trades WHERE created_at > now() - interval '7 days')
    ),
    'trading', jsonb_build_object(
      'total_trades', (SELECT count(*) FROM public.paper_trades),
      'trades_24h', (SELECT count(*) FROM public.paper_trades WHERE created_at > now() - interval '24 hours'),
      'buy_trades_24h', (SELECT count(*) FROM public.paper_trades WHERE created_at > now() - interval '24 hours' AND side = 'buy'),
      'sell_trades_24h', (SELECT count(*) FROM public.paper_trades WHERE created_at > now() - interval '24 hours' AND side = 'sell'),
      'buy_trades_total', (SELECT count(*) FROM public.paper_trades WHERE side = 'buy'),
      'sell_trades_total', (SELECT count(*) FROM public.paper_trades WHERE side = 'sell'),
      'open_positions', (SELECT count(*) FROM public.paper_positions),
      'stock_positions', (SELECT count(*) FROM public.paper_positions WHERE market = 'stock'),
      'crypto_positions', (SELECT count(*) FROM public.paper_positions WHERE market = 'crypto'),
      'long_positions', (SELECT count(*) FROM public.paper_positions WHERE side = 'long'),
      'short_positions', (SELECT count(*) FROM public.paper_positions WHERE side = 'short'),
      'open_limit_orders', (SELECT count(*) FROM public.limit_orders WHERE status IN ('pending','open','executing'))
    ),
    'revenue', jsonb_build_object(
      'paid_subscriptions', (SELECT count(*) FROM public.user_entitlements WHERE plan <> 'starter' AND status = 'active'),
      'total_purchases', (SELECT count(*) FROM public.purchases),
      'revenue_inr_total', COALESCE((SELECT sum(revenue_amount) FROM confirmed), 0),
      'revenue_inr_30d',   COALESCE((SELECT sum(revenue_amount) FROM confirmed WHERE created_at > now() - interval '30 days'), 0)
    ),
    'ai', (SELECT row_to_json(x)::jsonb FROM (
      SELECT
        count(*) FILTER (WHERE created_at > now() - interval '24 hours') AS requests_24h,
        count(*) FILTER (WHERE created_at > now() - interval '24 hours' AND status = 'success') AS success_24h,
        count(*) FILTER (WHERE created_at > now() - interval '24 hours' AND status <> 'success') AS errors_24h,
        COALESCE(sum(total_tokens) FILTER (WHERE created_at > now() - interval '24 hours'), 0) AS tokens_24h,
        COALESCE(sum(cost_estimate_usd) FILTER (WHERE created_at > now() - interval '24 hours'), 0) AS cost_usd_24h
      FROM public.ai_usage
    ) x),
    'credits', jsonb_build_object(
      'total_balance', (SELECT COALESCE(sum(credits), 0) FROM public.user_credits),
      'spent_24h', (SELECT COALESCE(-sum(delta), 0) FROM public.credit_ledger WHERE delta < 0 AND created_at > now() - interval '24 hours')
    ),
    'system', jsonb_build_object(
      'banned_users', (SELECT count(*) FROM public.user_bans WHERE (expires_at IS NULL OR expires_at > now())),
      'open_abuse_reports', (SELECT count(*) FROM public.abuse_reports WHERE status = 'open'),
      'failed_payments_24h', (SELECT count(*) FROM public.purchases WHERE status = 'failed' AND created_at > now() - interval '24 hours')
    )
  ) INTO result;

  RETURN result;
END;
$function$;
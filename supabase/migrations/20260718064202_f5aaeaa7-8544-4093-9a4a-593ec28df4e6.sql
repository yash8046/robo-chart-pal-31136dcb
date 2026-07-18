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
      COALESCE(
        NULLIF(p.paid_amount, 0),
        NULLIF(p.amount, 0),
        CASE p.product_id
          WHEN 'credits_25' THEN 49::numeric
          WHEN 'credits_60' THEN 99::numeric
          WHEN 'credits_150' THEN 199::numeric
          WHEN 'algo_99' THEN 99::numeric
          WHEN 'algo_299' THEN 299::numeric
          WHEN 'algo_499' THEN 499::numeric
          WHEN 'algo_99_yearly' THEN 999::numeric
          WHEN 'algo_299_yearly' THEN 2999::numeric
          WHEN 'algo_499_yearly' THEN 4999::numeric
          WHEN 'base_yearly' THEN 999::numeric
          WHEN 'pro_yearly' THEN 2999::numeric
          WHEN 'elite_yearly' THEN 4999::numeric
          ELSE 0::numeric
        END
      ) AS revenue_amount,
      COALESCE((p.raw_response->>'credits_added')::integer, 0) AS credits_added
    FROM public.purchases p
    WHERE p.is_test = false
  ), confirmed AS (
    SELECT * FROM priced_purchases
    WHERE status IN ('verified','credited','credits_granted','captured','paid','completed','success','succeeded')
       OR (status = 'credited_pending_verification' AND credits_added > 0)
  ), ai_24h AS (
    SELECT
      status,
      total_tokens,
      COALESCE(prompt_tokens, 0)     AS pt,
      COALESCE(completion_tokens, 0) AS ct,
      model
    FROM public.ai_usage
    WHERE created_at > now() - interval '24 hours'
  ), ai_cost AS (
    SELECT SUM(
      (pt::numeric / 1000000) * CASE
        WHEN model ILIKE '%gemini-2.5-pro%'        THEN 1.25
        WHEN model ILIKE '%gemini-3.1-pro%'        THEN 1.25
        WHEN model ILIKE '%gemini-2.5-flash-lite%' THEN 0.10
        WHEN model ILIKE '%gemini-2.5-flash%'      THEN 0.30
        WHEN model ILIKE '%gemini-3-flash%'        THEN 0.30
        WHEN model ILIKE '%gemini-3.1-flash%'      THEN 0.30
        WHEN model ILIKE '%gemini-3.5-flash%'      THEN 0.30
        WHEN model ILIKE '%gpt-5-nano%'            THEN 0.05
        WHEN model ILIKE '%gpt-5-mini%'            THEN 0.25
        WHEN model ILIKE '%gpt-5.4-nano%'          THEN 0.05
        WHEN model ILIKE '%gpt-5.4-mini%'          THEN 0.25
        WHEN model ILIKE '%gpt-5%'                 THEN 1.25
        ELSE 0.30
      END
      +
      (ct::numeric / 1000000) * CASE
        WHEN model ILIKE '%gemini-2.5-pro%'        THEN 10.00
        WHEN model ILIKE '%gemini-3.1-pro%'        THEN 10.00
        WHEN model ILIKE '%gemini-2.5-flash-lite%' THEN 0.40
        WHEN model ILIKE '%gemini-2.5-flash%'      THEN 2.50
        WHEN model ILIKE '%gemini-3-flash%'        THEN 2.50
        WHEN model ILIKE '%gemini-3.1-flash%'      THEN 2.50
        WHEN model ILIKE '%gemini-3.5-flash%'      THEN 2.50
        WHEN model ILIKE '%gpt-5-nano%'            THEN 0.40
        WHEN model ILIKE '%gpt-5-mini%'            THEN 2.00
        WHEN model ILIKE '%gpt-5.4-nano%'          THEN 0.40
        WHEN model ILIKE '%gpt-5.4-mini%'          THEN 2.00
        WHEN model ILIKE '%gpt-5%'                 THEN 10.00
        ELSE 2.50
      END
    ) AS cost_usd_24h
    FROM ai_24h
  ), queued_orders AS (
    SELECT * FROM public.limit_orders WHERE status IN ('pending','open','executing')
  )
  SELECT jsonb_build_object(
    'users', jsonb_build_object(
      'total', (SELECT count(*) FROM auth.users),
      'new_24h', (SELECT count(*) FROM auth.users WHERE created_at > now() - interval '24 hours'),
      'new_7d', (SELECT count(*) FROM auth.users WHERE created_at > now() - interval '7 days'),
      'active_24h', (SELECT count(*) FROM auth.users WHERE last_sign_in_at >= now() - interval '24 hours'),
      'active_7d',  (SELECT count(*) FROM auth.users WHERE last_sign_in_at >= now() - interval '7 days'),
      'traded_24h', (
        SELECT count(DISTINCT user_id) FROM (
          SELECT user_id FROM public.paper_trades WHERE created_at > now() - interval '24 hours'
          UNION
          SELECT user_id FROM queued_orders WHERE created_at > now() - interval '24 hours'
        ) u
      ),
      'traded_7d', (
        SELECT count(DISTINCT user_id) FROM (
          SELECT user_id FROM public.paper_trades WHERE created_at > now() - interval '7 days'
          UNION
          SELECT user_id FROM queued_orders WHERE created_at > now() - interval '7 days'
        ) u
      )
    ),
    'trading', jsonb_build_object(
      'total_trades', (SELECT count(*) FROM public.paper_trades) + (SELECT count(*) FROM queued_orders),
      'trades_24h', (SELECT count(*) FROM public.paper_trades WHERE created_at > now() - interval '24 hours')
                   + (SELECT count(*) FROM queued_orders WHERE created_at > now() - interval '24 hours'),
      'executed_trades_total', (SELECT count(*) FROM public.paper_trades),
      'executed_trades_24h', (SELECT count(*) FROM public.paper_trades WHERE created_at > now() - interval '24 hours'),
      'buy_trades_24h', (SELECT count(*) FROM public.paper_trades WHERE created_at > now() - interval '24 hours' AND side = 'buy'),
      'sell_trades_24h', (SELECT count(*) FROM public.paper_trades WHERE created_at > now() - interval '24 hours' AND side = 'sell'),
      'buy_trades_total', (SELECT count(*) FROM public.paper_trades WHERE side = 'buy'),
      'sell_trades_total', (SELECT count(*) FROM public.paper_trades WHERE side = 'sell'),
      'open_positions', (SELECT count(*) FROM public.paper_positions),
      'stock_positions', (SELECT count(*) FROM public.paper_positions WHERE market = 'stock'),
      'crypto_positions', (SELECT count(*) FROM public.paper_positions WHERE market = 'crypto'),
      'long_positions', (SELECT count(*) FROM public.paper_positions WHERE side = 'long'),
      'short_positions', (SELECT count(*) FROM public.paper_positions WHERE side = 'short'),
      'open_limit_orders', (SELECT count(*) FROM queued_orders),
      'queued_orders_24h', (SELECT count(*) FROM queued_orders WHERE created_at > now() - interval '24 hours')
    ),
    'revenue', jsonb_build_object(
      'paid_subscriptions', (SELECT count(*) FROM public.user_entitlements WHERE plan <> 'starter' AND status = 'active'),
      'total_purchases', (SELECT count(*) FROM public.purchases),
      'revenue_inr_total', COALESCE((SELECT sum(revenue_amount) FROM confirmed), 0),
      'revenue_inr_30d',   COALESCE((SELECT sum(revenue_amount) FROM confirmed WHERE created_at > now() - interval '30 days'), 0)
    ),
    'ai', jsonb_build_object(
      'requests_24h', (SELECT count(*) FROM ai_24h),
      'success_24h',  (SELECT count(*) FROM ai_24h WHERE status = 'success'),
      'errors_24h',   (SELECT count(*) FROM ai_24h WHERE status <> 'success'),
      'tokens_24h',   (SELECT COALESCE(sum(total_tokens), 0) FROM ai_24h),
      'cost_usd_24h', COALESCE((SELECT cost_usd_24h FROM ai_cost), 0)
    ),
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

REVOKE EXECUTE ON FUNCTION public.get_admin_dashboard_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_dashboard_stats() TO authenticated;
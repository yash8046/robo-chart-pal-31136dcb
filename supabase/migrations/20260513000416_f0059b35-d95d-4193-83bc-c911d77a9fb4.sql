CREATE OR REPLACE FUNCTION public.get_admin_dashboard_stats()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  result jsonb;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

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
      'revenue_inr_total', (SELECT COALESCE(sum(paid_amount),0) FROM public.purchases WHERE status = 'verified'),
      'revenue_inr_30d', (SELECT COALESCE(sum(paid_amount),0) FROM public.purchases WHERE status = 'verified' AND created_at > now() - interval '30 days')
    ),
    'ai', jsonb_build_object(
      'cache_entries', (SELECT count(*) FROM public.ai_insights_cache),
      'cache_24h', (SELECT count(*) FROM public.ai_insights_cache WHERE created_at > now() - interval '24 hours')
    ),
    'system', jsonb_build_object(
      'order_runs_24h', (SELECT count(*) FROM public.order_execution_runs WHERE started_at > now() - interval '24 hours'),
      'order_run_errors_24h', (SELECT count(*) FROM public.order_execution_runs WHERE started_at > now() - interval '24 hours' AND status = 'failed'),
      'push_tokens', (SELECT count(*) FROM public.device_tokens),
      'notifications_24h', (SELECT count(*) FROM public.notifications WHERE created_at > now() - interval '24 hours')
    ),
    'credits', jsonb_build_object(
      'subscribers', (SELECT count(*) FROM public.user_subscriptions),
      'avg_balance', (SELECT COALESCE(round(avg(daily_credits + monthly_credits + bonus_credits + purchased_credits)::numeric, 2), 0) FROM public.user_subscriptions)
    ),
    'generated_at', now()
  ) INTO result;
  RETURN result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_trading_leaderboards()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result jsonb;
BEGIN
  IF NOT is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  WITH
  active_users AS (
    SELECT
      pt.user_id,
      COUNT(*) AS trade_count,
      COALESCE(SUM(pt.pnl), 0) AS pnl_30d
    FROM public.paper_trades pt
    WHERE pt.created_at >= now() - interval '30 days'
    GROUP BY pt.user_id
    ORDER BY trade_count DESC
    LIMIT 10
  ),
  active_users_named AS (
    SELECT au.user_id, au.trade_count, au.pnl_30d, p.full_name, p.email
    FROM active_users au LEFT JOIN public.profiles p ON p.id = au.user_id
  ),

  top_symbols AS (
    SELECT
      pt.symbol, pt.market,
      COUNT(*) AS trade_count,
      COUNT(DISTINCT pt.user_id) AS user_count,
      COALESCE(SUM(pt.quantity * pt.price), 0) AS volume_inr
    FROM public.paper_trades pt
    WHERE pt.created_at >= now() - interval '30 days'
    GROUP BY pt.symbol, pt.market
    ORDER BY trade_count DESC
    LIMIT 10
  ),

  pnl_per_user AS (
    SELECT
      pt.user_id,
      COALESCE(SUM(pt.pnl), 0) AS total_pnl,
      COUNT(*) FILTER (WHERE pt.pnl IS NOT NULL AND pt.pnl <> 0) AS closed_trades
    FROM public.paper_trades pt
    GROUP BY pt.user_id
  ),
  top_profit AS (
    SELECT pu.user_id, pu.total_pnl, pu.closed_trades, p.full_name, p.email
    FROM pnl_per_user pu LEFT JOIN public.profiles p ON p.id = pu.user_id
    WHERE pu.total_pnl > 0
    ORDER BY pu.total_pnl DESC
    LIMIT 10
  ),
  top_loss AS (
    SELECT pu.user_id, pu.total_pnl, pu.closed_trades, p.full_name, p.email
    FROM pnl_per_user pu LEFT JOIN public.profiles p ON p.id = pu.user_id
    WHERE pu.total_pnl < 0
    ORDER BY pu.total_pnl ASC
    LIMIT 10
  ),

  -- Recent activity: filled paper trades + queued limit orders (exclude cancelled/failed)
  recent AS (
    (
      SELECT
        pt.id,
        pt.user_id,
        pt.symbol,
        pt.side,
        pt.price,
        pt.quantity,
        pt.pnl AS realized_pnl,
        pt.market,
        pt.currency,
        pt.created_at,
        'filled'::text AS status,
        p.full_name,
        p.email
      FROM public.paper_trades pt
      LEFT JOIN public.profiles p ON p.id = pt.user_id
      ORDER BY pt.created_at DESC
      LIMIT 30
    )
    UNION ALL
    (
      SELECT
        lo.id,
        lo.user_id,
        lo.symbol,
        lo.side,
        lo.limit_price AS price,
        lo.quantity,
        NULL::numeric AS realized_pnl,
        NULL::text AS market,
        NULL::text AS currency,
        lo.created_at,
        'queued'::text AS status,
        p.full_name,
        p.email
      FROM public.limit_orders lo
      LEFT JOIN public.profiles p ON p.id = lo.user_id
      WHERE lo.status = 'pending'
      ORDER BY lo.created_at DESC
      LIMIT 30
    )
  ),
  recent_sorted AS (
    SELECT * FROM recent ORDER BY created_at DESC LIMIT 25
  )

  SELECT jsonb_build_object(
    'most_active', COALESCE((SELECT jsonb_agg(to_jsonb(active_users_named)) FROM active_users_named), '[]'::jsonb),
    'top_symbols', COALESCE((SELECT jsonb_agg(to_jsonb(top_symbols)) FROM top_symbols), '[]'::jsonb),
    'top_profit',  COALESCE((SELECT jsonb_agg(to_jsonb(top_profit)) FROM top_profit), '[]'::jsonb),
    'top_loss',    COALESCE((SELECT jsonb_agg(to_jsonb(top_loss)) FROM top_loss), '[]'::jsonb),
    'recent_trades', COALESCE((SELECT jsonb_agg(to_jsonb(recent_sorted)) FROM recent_sorted), '[]'::jsonb),
    'generated_at', to_jsonb(now())
  ) INTO result;

  RETURN result;
END;
$$;

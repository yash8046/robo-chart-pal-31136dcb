CREATE OR REPLACE FUNCTION public.admin_trading_leaderboards()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  result jsonb;
BEGIN
  IF NOT is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  WITH
  realized_per_user AS (
    SELECT pt.user_id,
      COALESCE(SUM(pt.pnl), 0) AS realized_pnl,
      COUNT(*) FILTER (WHERE pt.pnl IS NOT NULL AND pt.pnl <> 0) AS closed_trades
    FROM public.paper_trades pt
    GROUP BY pt.user_id
  ),
  realized_30d_per_user AS (
    SELECT pt.user_id, COALESCE(SUM(pt.pnl), 0) AS realized_pnl_30d
    FROM public.paper_trades pt
    WHERE pt.created_at >= now() - interval '30 days'
    GROUP BY pt.user_id
  ),
  unrealized_per_user AS (
    SELECT pp.user_id,
      COALESCE(SUM((pp.current_price - pp.entry_price) * pp.quantity), 0) AS unrealized_pnl,
      COUNT(*) AS open_positions
    FROM public.paper_positions pp
    GROUP BY pp.user_id
  ),
  active_users AS (
    SELECT pt.user_id, COUNT(*) AS trade_count
    FROM public.paper_trades pt
    WHERE pt.created_at >= now() - interval '30 days'
    GROUP BY pt.user_id
    ORDER BY trade_count DESC
    LIMIT 100
  ),
  active_users_named AS (
    SELECT au.user_id,
      au.trade_count,
      (COALESCE(r30.realized_pnl_30d, 0) + COALESCE(u.unrealized_pnl, 0)) AS pnl_30d,
      COALESCE(r30.realized_pnl_30d, 0) AS realized_pnl_30d,
      COALESCE(u.unrealized_pnl, 0) AS unrealized_pnl,
      COALESCE(u.open_positions, 0) AS open_positions,
      p.full_name, p.email
    FROM active_users au
    LEFT JOIN realized_30d_per_user r30 ON r30.user_id = au.user_id
    LEFT JOIN unrealized_per_user u ON u.user_id = au.user_id
    LEFT JOIN public.profiles p ON p.id = au.user_id
    ORDER BY au.trade_count DESC
  ),
  top_symbols AS (
    SELECT pt.symbol, pt.market, COUNT(*) AS trade_count,
      COUNT(DISTINCT pt.user_id) AS user_count,
      COALESCE(SUM(pt.quantity * pt.price), 0) AS volume_inr
    FROM public.paper_trades pt
    WHERE pt.created_at >= now() - interval '30 days'
    GROUP BY pt.symbol, pt.market
    ORDER BY trade_count DESC
    LIMIT 100
  ),
  pnl_per_user AS (
    SELECT
      COALESCE(r.user_id, u.user_id) AS user_id,
      COALESCE(r.realized_pnl, 0) + COALESCE(u.unrealized_pnl, 0) AS total_pnl,
      COALESCE(r.realized_pnl, 0) AS realized_pnl,
      COALESCE(u.unrealized_pnl, 0) AS unrealized_pnl,
      COALESCE(r.closed_trades, 0) AS closed_trades,
      COALESCE(u.open_positions, 0) AS open_positions
    FROM realized_per_user r
    FULL OUTER JOIN unrealized_per_user u ON u.user_id = r.user_id
  ),
  top_profit AS (
    SELECT pu.user_id, pu.total_pnl, pu.realized_pnl, pu.unrealized_pnl,
      pu.closed_trades, pu.open_positions, p.full_name, p.email
    FROM pnl_per_user pu LEFT JOIN public.profiles p ON p.id = pu.user_id
    WHERE pu.total_pnl > 0
    ORDER BY pu.total_pnl DESC
    LIMIT 100
  ),
  top_loss AS (
    SELECT pu.user_id, pu.total_pnl, pu.realized_pnl, pu.unrealized_pnl,
      pu.closed_trades, pu.open_positions, p.full_name, p.email
    FROM pnl_per_user pu LEFT JOIN public.profiles p ON p.id = pu.user_id
    WHERE pu.total_pnl < 0
    ORDER BY pu.total_pnl ASC
    LIMIT 100
  ),
  top_levels AS (
    SELECT ul.user_id, ul.level, ul.xp, ul.tag,
      p.full_name, p.email
    FROM public.user_levels ul
    LEFT JOIN public.profiles p ON p.id = ul.user_id
    ORDER BY ul.level DESC, ul.xp DESC
    LIMIT 100
  ),
  recent AS (
    (
      SELECT pt.id, pt.user_id, pt.symbol, pt.side, pt.price, pt.quantity,
        pt.pnl AS realized_pnl, pt.market, pt.currency, pt.created_at,
        'filled'::text AS status, p.full_name, p.email
      FROM public.paper_trades pt
      LEFT JOIN public.profiles p ON p.id = pt.user_id
      ORDER BY pt.created_at DESC
      LIMIT 150
    )
    UNION ALL
    (
      SELECT lo.id, lo.user_id, lo.symbol, lo.side, lo.limit_price AS price, lo.quantity,
        NULL::numeric AS realized_pnl, NULL::text AS market, NULL::text AS currency,
        lo.created_at, 'queued'::text AS status, p.full_name, p.email
      FROM public.limit_orders lo
      LEFT JOIN public.profiles p ON p.id = lo.user_id
      WHERE lo.status = 'pending'
      ORDER BY lo.created_at DESC
      LIMIT 150
    )
  ),
  recent_sorted AS (
    SELECT * FROM recent ORDER BY created_at DESC LIMIT 200
  )
  SELECT jsonb_build_object(
    'most_active', COALESCE((SELECT jsonb_agg(to_jsonb(active_users_named)) FROM active_users_named), '[]'::jsonb),
    'top_symbols', COALESCE((SELECT jsonb_agg(to_jsonb(top_symbols)) FROM top_symbols), '[]'::jsonb),
    'top_profit',  COALESCE((SELECT jsonb_agg(to_jsonb(top_profit)) FROM top_profit), '[]'::jsonb),
    'top_loss',    COALESCE((SELECT jsonb_agg(to_jsonb(top_loss)) FROM top_loss), '[]'::jsonb),
    'top_levels',  COALESCE((SELECT jsonb_agg(to_jsonb(top_levels)) FROM top_levels), '[]'::jsonb),
    'recent_trades', COALESCE((SELECT jsonb_agg(to_jsonb(recent_sorted)) FROM recent_sorted), '[]'::jsonb),
    'generated_at', to_jsonb(now())
  ) INTO result;
  RETURN result;
END;
$function$;
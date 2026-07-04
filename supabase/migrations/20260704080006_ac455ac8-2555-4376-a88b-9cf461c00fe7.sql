
-- Fix admin_user_detail: limit_orders has no `filled_at` column (it's `executed_at`).
-- Also unify "active streak" logic with the app: a reward-claim streak is only
-- valid if the user actually claimed today or yesterday. Stale streaks (last
-- claim older than 1 day) count as 0 so admins don't see inactive accounts
-- polluting the "Top Active Daily Streaks" leaderboard.

CREATE OR REPLACE FUNCTION public.admin_user_detail(_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  result jsonb;
  v_streak int;
  v_last date;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;

  SELECT COALESCE(daily_reward_streak, 0), last_daily_claim
    INTO v_streak, v_last
  FROM public.user_subscriptions WHERE user_id = _user_id;

  -- Active only when last claim is today or yesterday
  IF v_last IS NULL OR v_last < (CURRENT_DATE - INTERVAL '1 day')::date THEN
    v_streak := 0;
  END IF;

  SELECT jsonb_build_object(
    'user', jsonb_build_object(
      'id', u.id, 'email', u.email, 'created_at', u.created_at, 'last_sign_in_at', u.last_sign_in_at,
      'full_name', p.full_name, 'avatar_preset', p.avatar_preset
    ),
    'profile', jsonb_build_object(
      'country', p.country, 'contact_number', p.contact_number, 'gender', p.gender, 'age', p.age,
      'preferred_language', p.preferred_language, 'theme_preference', p.theme_preference,
      'user_region', p.user_region, 'display_currency', p.display_currency,
      'region_chosen_at', p.region_chosen_at,
      'notification_markets', COALESCE(p.notification_markets, ARRAY[]::text[]),
      'notification_timezone', p.notification_timezone,
      'onboarding_completed', p.onboarding_completed,
      'onboarding_completed_at', p.onboarding_completed_at
    ),
    'subscription', to_jsonb(s.*),
    'entitlement', to_jsonb(e.*),
    'ban', to_jsonb(b.*),
    'roles', COALESCE((SELECT jsonb_agg(role) FROM public.user_roles WHERE user_id = u.id), '[]'::jsonb),
    'stats', jsonb_build_object(
      'trades', (SELECT count(*) FROM public.paper_trades WHERE user_id = u.id),
      'regular_trades', (SELECT count(*) FROM public.paper_trades WHERE user_id = u.id AND (mode IS NULL OR mode <> 'sip')),
      'sip_mode_trades', (SELECT count(*) FROM public.paper_trades WHERE user_id = u.id AND mode = 'sip'),
      'sip_transactions', (SELECT count(*) FROM public.sip_transactions WHERE user_id = u.id AND status = 'success'),
      'positions', (SELECT count(*) FROM public.paper_positions WHERE user_id = u.id),
      'open_orders', (SELECT count(*) FROM public.limit_orders WHERE user_id = u.id AND status IN ('pending','open','executing')),
      'realized_pnl', (SELECT COALESCE(sum(pnl), 0) FROM public.paper_trades WHERE user_id = u.id),
      'unrealized_pnl', (SELECT COALESCE(sum((current_price - entry_price) * quantity), 0) FROM public.paper_positions WHERE user_id = u.id),
      'total_pnl', (
        (SELECT COALESCE(sum(pnl), 0) FROM public.paper_trades WHERE user_id = u.id)
        + (SELECT COALESCE(sum((current_price - entry_price) * quantity), 0) FROM public.paper_positions WHERE user_id = u.id)
      ),
      'total_volume', (SELECT COALESCE(sum(total), 0) FROM public.paper_trades WHERE user_id = u.id),
      'winning_trades', (SELECT count(*) FROM public.paper_trades WHERE user_id = u.id AND pnl > 0),
      'losing_trades', (SELECT count(*) FROM public.paper_trades WHERE user_id = u.id AND pnl < 0)
    ),
    'gamification', jsonb_build_object(
      'xp', COALESCE((SELECT xp FROM public.user_levels WHERE user_id = u.id), 0),
      'level', COALESCE((SELECT level FROM public.user_levels WHERE user_id = u.id), 1),
      'tag', COALESCE((SELECT tag FROM public.user_levels WHERE user_id = u.id), 'Novice'),
      'achievements_unlocked', (SELECT count(*) FROM public.user_achievements WHERE user_id = u.id),
      'achievement_ids', COALESCE((SELECT jsonb_agg(achievement_id ORDER BY unlocked_at DESC) FROM public.user_achievements WHERE user_id = u.id), '[]'::jsonb),
      -- Unified with app: reward-claim streak, invalidated when stale
      'current_streak', v_streak,
      'longest_streak', COALESCE((SELECT daily_reward_streak FROM public.user_subscriptions WHERE user_id = u.id), 0),
      'last_login_date', v_last,
      'login_streak', COALESCE((SELECT current_streak FROM public.user_streaks WHERE user_id = u.id), 0),
      'login_last_date', (SELECT last_login_date FROM public.user_streaks WHERE user_id = u.id)
    ),
    'recent_trades', COALESCE((
      SELECT jsonb_agg(row_to_json(t))
      FROM (
        SELECT id, symbol, side, price, quantity, total, pnl, market, currency, mode, created_at
        FROM public.paper_trades
        WHERE user_id = u.id
        ORDER BY created_at DESC
        LIMIT 25
      ) t
    ), '[]'::jsonb),
    'recent_orders', COALESCE((
      SELECT jsonb_agg(row_to_json(o))
      FROM (
        SELECT id, symbol, side, limit_price, quantity, status, created_at, executed_at, expires_at
        FROM public.limit_orders
        WHERE user_id = u.id
        ORDER BY created_at DESC
        LIMIT 15
      ) o
    ), '[]'::jsonb)
  ) INTO result
  FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    LEFT JOIN public.user_subscriptions s ON s.user_id = u.id
    LEFT JOIN public.user_entitlements e ON e.user_id = u.id
    LEFT JOIN public.user_bans b ON b.user_id = u.id
  WHERE u.id = _user_id;

  RETURN result;
END;
$function$;

-- Leaderboard: only show users whose reward streak is still active
-- (claimed today or yesterday). Filters out abandoned/inactive accounts
-- whose historical streak never got reset.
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
  -- Only ACTIVE reward-claim streaks (claim today or yesterday).
  -- Field names preserved so the existing admin UI reads them unchanged.
  top_streaks AS (
    SELECT s.user_id,
      s.daily_reward_streak AS current_streak,
      s.daily_reward_streak AS longest_streak,
      s.last_daily_claim   AS last_login_date,
      p.full_name, p.email
    FROM public.user_subscriptions s
    LEFT JOIN public.profiles p ON p.id = s.user_id
    WHERE s.daily_reward_streak > 0
      AND s.last_daily_claim IS NOT NULL
      AND s.last_daily_claim >= (CURRENT_DATE - INTERVAL '1 day')::date
    ORDER BY s.daily_reward_streak DESC, s.last_daily_claim DESC NULLS LAST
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
    'most_active',  COALESCE((SELECT jsonb_agg(to_jsonb(active_users_named)) FROM active_users_named), '[]'::jsonb),
    'top_symbols',  COALESCE((SELECT jsonb_agg(to_jsonb(top_symbols)) FROM top_symbols), '[]'::jsonb),
    'top_profit',   COALESCE((SELECT jsonb_agg(to_jsonb(top_profit)) FROM top_profit), '[]'::jsonb),
    'top_loss',     COALESCE((SELECT jsonb_agg(to_jsonb(top_loss)) FROM top_loss), '[]'::jsonb),
    'top_levels',   COALESCE((SELECT jsonb_agg(to_jsonb(top_levels)) FROM top_levels), '[]'::jsonb),
    'top_streaks',  COALESCE((SELECT jsonb_agg(to_jsonb(top_streaks)) FROM top_streaks), '[]'::jsonb),
    'recent_trades',COALESCE((SELECT jsonb_agg(to_jsonb(recent_sorted)) FROM recent_sorted), '[]'::jsonb),
    'generated_at', to_jsonb(now())
  ) INTO result;
  RETURN result;
END;
$function$;

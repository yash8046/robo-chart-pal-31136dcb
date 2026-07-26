CREATE OR REPLACE FUNCTION public.admin_product_revenue_amount(_product_id text)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE _product_id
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
  END;
$$;

CREATE OR REPLACE FUNCTION public.admin_revenue_order_key(_purchase_token text, _order_id text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT COALESCE(
    NULLIF(_purchase_token, ''),
    NULLIF(regexp_replace(COALESCE(_order_id, ''), '\.\.[0-9]+$', ''), ''),
    ''
  );
$$;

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
      public.admin_revenue_order_key(p.purchase_token, p.order_id) AS order_key,
      p.created_at,
      p.status,
      COALESCE(
        NULLIF(p.paid_amount, 0),
        NULLIF(p.amount, 0),
        public.admin_product_revenue_amount(p.product_id)
      ) AS revenue_amount,
      COALESCE((p.raw_response->>'credits_added')::integer, 0) AS credits_added
    FROM public.purchases p
    WHERE p.is_test = false
  ), confirmed_purchases AS (
    SELECT * FROM priced_purchases
    WHERE status IN ('verified','credited','credits_granted','captured','paid','completed','success','succeeded','verified_duplicate_credit','duplicate_verified')
       OR (status = 'credited_pending_verification' AND credits_added > 0)
  ), orphan_revenue AS (
    SELECT
      public.admin_revenue_order_key(o.purchase_token, o.order_id) AS order_key,
      COALESCE(o.purchase_time, o.first_seen_at, o.last_seen_at, now()) AS created_at,
      COALESCE(
        NULLIF(o.estimated_amount, 0),
        public.admin_product_revenue_amount(o.product_id)
      ) AS revenue_amount
    FROM public.orphan_play_purchases o
    WHERE NOT EXISTS (
      SELECT 1
      FROM confirmed_purchases cp
      WHERE cp.order_key <> ''
        AND cp.order_key = public.admin_revenue_order_key(o.purchase_token, o.order_id)
    )
  ), confirmed AS (
    SELECT created_at, revenue_amount FROM confirmed_purchases
    UNION ALL
    SELECT created_at, revenue_amount FROM orphan_revenue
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
      'total_purchases', (SELECT count(*) FROM public.purchases) + (SELECT count(*) FROM orphan_revenue),
      'revenue_inr_total', COALESCE((SELECT sum(revenue_amount) FROM confirmed), 0),
      'revenue_inr_30d',   COALESCE((SELECT sum(revenue_amount) FROM confirmed WHERE created_at > now() - interval '30 days'), 0),
      'unattributed_play_revenue', COALESCE((SELECT sum(revenue_amount) FROM orphan_revenue), 0),
      'unattributed_play_orders', COALESCE((SELECT count(*) FROM orphan_revenue), 0)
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

CREATE OR REPLACE FUNCTION public.admin_statistics_overview()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  result jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_admin(v_uid) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  WITH
    total AS (SELECT count(*)::int AS n FROM profiles),
    new_users AS (
      SELECT
        count(*) FILTER (WHERE created_at >= now() - interval '1 day')::int  AS d1,
        count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS d7,
        count(*) FILTER (WHERE created_at >= now() - interval '30 days')::int AS d30
      FROM profiles
    ),
    onboarded AS (
      SELECT count(*) FILTER (WHERE onboarding_completed)::int AS completed,
             count(*)::int AS total
      FROM profiles
    ),
    signups_daily AS (
      SELECT
        to_char(d::date, 'YYYY-MM-DD') AS day,
        coalesce(c.n, 0)::int AS count
      FROM generate_series(
        (now() - interval '29 days')::date,
        now()::date,
        '1 day'::interval
      ) d
      LEFT JOIN (
        SELECT created_at::date AS day, count(*)::int AS n
        FROM profiles
        WHERE created_at >= now() - interval '30 days'
        GROUP BY 1
      ) c ON c.day = d::date
      ORDER BY d
    ),
    by_country AS (
      SELECT coalesce(nullif(trim(country), ''), 'Unknown') AS label,
             count(*)::int AS count
      FROM profiles GROUP BY 1 ORDER BY count DESC LIMIT 20
    ),
    by_gender AS (
      SELECT coalesce(nullif(trim(gender), ''), 'unspecified') AS label,
             count(*)::int AS count
      FROM profiles GROUP BY 1
    ),
    by_region AS (
      SELECT coalesce(user_region, 'INDIA') AS label, count(*)::int AS count
      FROM profiles GROUP BY 1
    ),
    by_currency AS (
      SELECT coalesce(display_currency, 'INR') AS label, count(*)::int AS count
      FROM profiles GROUP BY 1
    ),
    by_theme AS (
      SELECT coalesce(nullif(theme_preference, ''), 'system') AS label, count(*)::int AS count
      FROM profiles GROUP BY 1
    ),
    by_tz AS (
      SELECT coalesce(nullif(notification_timezone, ''), 'Unknown') AS label, count(*)::int AS count
      FROM profiles GROUP BY 1 ORDER BY count DESC LIMIT 15
    ),
    notif_markets AS (
      SELECT m AS label, count(*)::int AS count
      FROM profiles, unnest(coalesce(notification_markets, ARRAY[]::text[])) AS m
      GROUP BY m ORDER BY count DESC
    ),
    active_users AS (
      SELECT
        (SELECT count(DISTINCT user_id)::int FROM paper_trades WHERE created_at >= now() - interval '1 day')   AS dau,
        (SELECT count(DISTINCT user_id)::int FROM paper_trades WHERE created_at >= now() - interval '7 days')  AS wau,
        (SELECT count(DISTINCT user_id)::int FROM paper_trades WHERE created_at >= now() - interval '30 days') AS mau
    ),
    trade_totals AS (
      SELECT
        count(*)::int AS total_trades,
        count(*) FILTER (WHERE created_at >= now() - interval '1 day')::int  AS trades_24h,
        count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS trades_7d
      FROM paper_trades
    ),
    trades_by_market AS (
      SELECT coalesce(market, 'stock') AS label, count(*)::int AS count
      FROM paper_trades GROUP BY 1
    ),
    top_symbols AS (
      SELECT symbol AS label, count(*)::int AS count
      FROM paper_trades
      WHERE created_at >= now() - interval '30 days' AND symbol IS NOT NULL
      GROUP BY symbol ORDER BY count DESC LIMIT 10
    ),
    trades_daily AS (
      SELECT
        to_char(d::date, 'YYYY-MM-DD') AS day,
        coalesce(c.n, 0)::int AS count
      FROM generate_series(
        (now() - interval '29 days')::date,
        now()::date,
        '1 day'::interval
      ) d
      LEFT JOIN (
        SELECT created_at::date AS day, count(*)::int AS n
        FROM paper_trades
        WHERE created_at >= now() - interval '30 days'
        GROUP BY 1
      ) c ON c.day = d::date
      ORDER BY d
    ),
    purchase_rev AS (
      SELECT
        public.admin_revenue_order_key(purchase_token, order_id) AS order_key,
        created_at,
        COALESCE(
          NULLIF(paid_amount, 0),
          NULLIF(amount, 0),
          public.admin_product_revenue_amount(product_id)
        ) AS revenue_amount
      FROM purchases
      WHERE coalesce(is_test, false) = false
        AND status IN ('captured', 'paid', 'completed', 'success', 'succeeded', 'verified', 'credited', 'credits_granted', 'verified_duplicate_credit', 'duplicate_verified')
    ),
    orphan_rev AS (
      SELECT
        public.admin_revenue_order_key(o.purchase_token, o.order_id) AS order_key,
        COALESCE(o.purchase_time, o.first_seen_at, o.last_seen_at, now()) AS created_at,
        COALESCE(
          NULLIF(o.estimated_amount, 0),
          public.admin_product_revenue_amount(o.product_id)
        ) AS revenue_amount
      FROM orphan_play_purchases o
      WHERE NOT EXISTS (
        SELECT 1
        FROM purchase_rev pr
        WHERE pr.order_key <> ''
          AND pr.order_key = public.admin_revenue_order_key(o.purchase_token, o.order_id)
      )
    ),
    revenue_lines AS (
      SELECT created_at, revenue_amount FROM purchase_rev
      UNION ALL
      SELECT created_at, revenue_amount FROM orphan_rev
    ),
    rev AS (
      SELECT
        coalesce(sum(revenue_amount), 0)::numeric AS lifetime_inr,
        coalesce(sum(revenue_amount) FILTER (WHERE created_at >= now() - interval '30 days'), 0)::numeric AS mtd_inr,
        count(*) FILTER (WHERE created_at >= now() - interval '30 days')::int AS purchases_30d
      FROM revenue_lines
    ),
    subs AS (
      SELECT coalesce(plan, 'starter') AS label, count(*)::int AS count
      FROM user_subscriptions
      GROUP BY 1
    ),
    levels AS (
      SELECT coalesce(round(avg(level))::int, 1) AS avg_level,
             coalesce(max(level), 1) AS max_level,
             count(*) FILTER (WHERE level >= 10)::int AS lvl_10_plus,
             count(*) FILTER (WHERE level >= 50)::int AS lvl_50_plus
      FROM user_levels
    ),
    credit_stats AS (
      SELECT
        coalesce(sum(daily_credits + monthly_credits + topup_credits + bonus_credits), 0)::bigint AS total_outstanding
      FROM user_credit_balances
    )
  SELECT jsonb_build_object(
    'overview', jsonb_build_object(
      'total_users',     (SELECT n FROM total),
      'new_24h',         (SELECT d1 FROM new_users),
      'new_7d',          (SELECT d7 FROM new_users),
      'new_30d',         (SELECT d30 FROM new_users),
      'onboarded',       (SELECT completed FROM onboarded),
      'onboarded_total', (SELECT total FROM onboarded),
      'dau',             (SELECT dau FROM active_users),
      'wau',             (SELECT wau FROM active_users),
      'mau',             (SELECT mau FROM active_users)
    ),
    'signups_daily',   (SELECT coalesce(jsonb_agg(jsonb_build_object('day', day, 'count', count) ORDER BY day), '[]'::jsonb) FROM signups_daily),
    'by_country',      (SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', count) ORDER BY count DESC), '[]'::jsonb) FROM by_country),
    'by_gender',       (SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', count)), '[]'::jsonb) FROM by_gender),
    'by_region',       (SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', count)), '[]'::jsonb) FROM by_region),
    'by_currency',     (SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', count)), '[]'::jsonb) FROM by_currency),
    'by_theme',        (SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', count)), '[]'::jsonb) FROM by_theme),
    'by_timezone',     (SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', count) ORDER BY count DESC), '[]'::jsonb) FROM by_tz),
    'notification_markets', (SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', count) ORDER BY count DESC), '[]'::jsonb) FROM notif_markets),
    'trading', jsonb_build_object(
      'total',     (SELECT total_trades FROM trade_totals),
      'last_24h',  (SELECT trades_24h   FROM trade_totals),
      'last_7d',   (SELECT trades_7d    FROM trade_totals),
      'by_market', (SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', count)), '[]'::jsonb) FROM trades_by_market),
      'top_symbols', (SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', count) ORDER BY count DESC), '[]'::jsonb) FROM top_symbols),
      'daily',     (SELECT coalesce(jsonb_agg(jsonb_build_object('day', day, 'count', count) ORDER BY day), '[]'::jsonb) FROM trades_daily)
    ),
    'revenue', jsonb_build_object(
      'lifetime_inr',   (SELECT lifetime_inr   FROM rev),
      'mtd_inr',        (SELECT mtd_inr        FROM rev),
      'purchases_30d',  (SELECT purchases_30d  FROM rev),
      'active_subs',    (SELECT coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', count) ORDER BY count DESC), '[]'::jsonb) FROM subs)
    ),
    'engagement', jsonb_build_object(
      'avg_level',   (SELECT avg_level   FROM levels),
      'max_level',   (SELECT max_level   FROM levels),
      'lvl_10_plus', (SELECT lvl_10_plus FROM levels),
      'lvl_50_plus', (SELECT lvl_50_plus FROM levels)
    ),
    'credits', jsonb_build_object(
      'outstanding', (SELECT total_outstanding FROM credit_stats)
    )
  ) INTO result;

  RETURN result;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_product_revenue_amount(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_revenue_order_key(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_product_revenue_amount(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_revenue_order_key(text, text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.get_admin_dashboard_stats() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_statistics_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_dashboard_stats() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_statistics_overview() TO authenticated;
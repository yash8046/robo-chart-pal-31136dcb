-- Run lifecycle telemetry for notification jobs (one row per run, no per-user rows).
CREATE TABLE IF NOT EXISTS public.notification_job_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  status text NOT NULL DEFAULT 'started',
  records_examined integer NOT NULL DEFAULT 0,
  records_processed integer NOT NULL DEFAULT 0,
  recipients_found integer NOT NULL DEFAULT 0,
  devices_found integer NOT NULL DEFAULT 0,
  notifications_queued integer NOT NULL DEFAULT 0,
  sent integer NOT NULL DEFAULT 0,
  failed integer NOT NULL DEFAULT 0,
  suppressed integer NOT NULL DEFAULT 0,
  error text,
  details jsonb
);
GRANT ALL ON public.notification_job_runs TO service_role;
GRANT SELECT ON public.notification_job_runs TO authenticated;
ALTER TABLE public.notification_job_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins can read notification job runs" ON public.notification_job_runs
  FOR SELECT TO authenticated USING (public.is_admin(auth.uid()));
CREATE INDEX IF NOT EXISTS idx_notification_job_runs_job_started ON public.notification_job_runs (job, started_at DESC);

-- Checkpoints for incremental jobs. Advanced only after a fully successful run.
CREATE TABLE IF NOT EXISTS public.notification_job_checkpoints (
  job text PRIMARY KEY,
  cursor_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.notification_job_checkpoints TO service_role;
ALTER TABLE public.notification_job_checkpoints ENABLE ROW LEVEL SECURITY;

-- Indexes for symbol-first targeting.
CREATE INDEX IF NOT EXISTS idx_user_watchlist_norm_symbol_user ON public.user_watchlist ((upper(btrim(symbol))), user_id);
CREATE INDEX IF NOT EXISTS idx_paper_positions_symbol ON public.paper_positions (symbol);
CREATE INDEX IF NOT EXISTS idx_paper_positions_user ON public.paper_positions (user_id);
CREATE INDEX IF NOT EXISTS idx_sip_holdings_symbol ON public.sip_holdings (symbol);

-- Broadcast targeting: keyset page of eligible users plus their devices.
CREATE OR REPLACE FUNCTION public.notif_eligible_devices(p_col text, p_market text, p_after uuid, p_limit integer)
RETURNS TABLE(user_id uuid, first_name text, token_id uuid, token text, platform text)
LANGUAGE plpgsql STABLE SET search_path = public AS $fn$
BEGIN
  IF p_col IS NOT NULL AND NOT (p_col = ANY (ARRAY['price_alerts','sip_updates','announcements','market_insights','education','portfolio_updates','market_open','market_close','watchlist_alerts','ai_insights','breaking_news','major_price_moves','daily_summary','limit_filled','stop_loss_hit','take_profit_hit'])) THEN
    RAISE EXCEPTION 'invalid preference column %', p_col;
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 1000 THEN
    RAISE EXCEPTION 'invalid page size %', p_limit;
  END IF;
  RETURN QUERY EXECUTE format($q$
    WITH u AS (
      SELECT np.user_id FROM public.notification_preferences np
      WHERE ($1::uuid IS NULL OR np.user_id > $1)
        AND %s
        AND ($2::text IS NULL OR np.selected_notification_markets IS NULL OR $2 = ANY (np.selected_notification_markets))
      ORDER BY np.user_id
      LIMIT $3
    )
    SELECT u.user_id,
           NULLIF((regexp_split_to_array(regexp_replace(coalesce(p.full_name, ''), '^\s+|\s+$', '', 'g'), '\s+'))[1], ''),
           dt.id, dt.token, dt.platform
    FROM u
    LEFT JOIN public.device_tokens dt ON dt.user_id = u.user_id
    LEFT JOIN public.profiles p ON p.id = u.user_id
    ORDER BY u.user_id
  $q$, CASE WHEN p_col IS NULL THEN 'true' ELSE format('np.%I IS TRUE', p_col) END)
  USING p_after, p_market, p_limit;
END;
$fn$;

-- Watchlist: distinct symbols watched by eligible users (bounded by symbol universe).
CREATE OR REPLACE FUNCTION public.watchlist_alert_symbols()
RETURNS TABLE(symbol text)
LANGUAGE sql STABLE SET search_path = public AS $fn$
  SELECT DISTINCT upper(btrim(w.symbol))
  FROM public.user_watchlist w
  JOIN public.notification_preferences np
    ON np.user_id = w.user_id AND np.notifications_enabled IS TRUE AND np.watchlist_alerts IS TRUE
  WHERE w.symbol IS NOT NULL AND btrim(w.symbol) <> '';
$fn$;

-- Watchlist: keyset page of eligible users who watch at least one moving symbol.
CREATE OR REPLACE FUNCTION public.watchlist_mover_subscribers(p_symbols text[], p_after uuid, p_limit integer)
RETURNS TABLE(user_id uuid, symbols text[])
LANGUAGE sql STABLE SET search_path = public AS $fn$
  SELECT w.user_id, array_agg(DISTINCT upper(btrim(w.symbol)))
  FROM public.user_watchlist w
  JOIN public.notification_preferences np
    ON np.user_id = w.user_id AND np.notifications_enabled IS TRUE AND np.watchlist_alerts IS TRUE
  WHERE upper(btrim(w.symbol)) = ANY (p_symbols)
    AND (p_after IS NULL OR w.user_id > p_after)
  GROUP BY w.user_id
  ORDER BY w.user_id
  LIMIT least(greatest(coalesce(p_limit, 500), 1), 1000);
$fn$;

-- Portfolio: distinct held symbols of eligible users.
CREATE OR REPLACE FUNCTION public.portfolio_alert_symbols()
RETURNS TABLE(symbol text, kind text)
LANGUAGE sql STABLE SET search_path = public AS $fn$
  SELECT DISTINCT h.symbol, h.kind FROM (
    SELECT pp.user_id, pp.symbol, CASE WHEN pp.market = 'crypto' THEN 'crypto' ELSE 'stock' END AS kind FROM public.paper_positions pp
    UNION ALL
    SELECT sh.user_id, sh.symbol, CASE WHEN sh.asset_type = 'crypto' THEN 'crypto' ELSE 'stock' END FROM public.sip_holdings sh
  ) h
  JOIN public.notification_preferences np
    ON np.user_id = h.user_id AND np.notifications_enabled IS TRUE AND np.portfolio_updates IS TRUE
  WHERE h.symbol IS NOT NULL AND h.symbol <> '';
$fn$;

-- Portfolio: keyset page of eligible users holding at least one moving symbol.
CREATE OR REPLACE FUNCTION public.portfolio_mover_holders(p_symbols text[], p_after uuid, p_limit integer)
RETURNS TABLE(user_id uuid, markets text[], tz text, holdings jsonb)
LANGUAGE sql STABLE SET search_path = public AS $fn$
  WITH h AS (
    SELECT pp.user_id, pp.symbol, CASE WHEN pp.market = 'crypto' THEN 'crypto' ELSE 'stock' END AS kind
      FROM public.paper_positions pp WHERE pp.symbol = ANY (p_symbols)
    UNION
    SELECT sh.user_id, sh.symbol, CASE WHEN sh.asset_type = 'crypto' THEN 'crypto' ELSE 'stock' END
      FROM public.sip_holdings sh WHERE sh.symbol = ANY (p_symbols)
  )
  SELECT h.user_id, np.selected_notification_markets,
         coalesce(nullif(p.notification_timezone, ''), 'Asia/Kolkata'),
         jsonb_agg(jsonb_build_object('symbol', h.symbol, 'kind', h.kind))
  FROM h
  JOIN public.notification_preferences np
    ON np.user_id = h.user_id AND np.notifications_enabled IS TRUE AND np.portfolio_updates IS TRUE
  LEFT JOIN public.profiles p ON p.id = h.user_id
  WHERE p_after IS NULL OR h.user_id > p_after
  GROUP BY h.user_id, np.selected_notification_markets, p.notification_timezone
  ORDER BY h.user_id
  LIMIT least(greatest(coalesce(p_limit, 500), 1), 1000);
$fn$;

-- Milestones (profit): users with trades in (since, until], with DB-side realized totals.
CREATE OR REPLACE FUNCTION public.milestone_profit_candidates(p_since timestamptz, p_until timestamptz, p_after uuid, p_limit integer)
RETURNS TABLE(user_id uuid, realized_native numeric, realized_usd numeric, existing_keys text[])
LANGUAGE sql STABLE SET search_path = public AS $fn$
  WITH u AS (
    SELECT DISTINCT t.user_id FROM public.paper_trades t
    WHERE t.user_id IS NOT NULL
      AND (p_since IS NULL OR t.created_at > p_since)
      AND t.created_at <= p_until
      AND (p_after IS NULL OR t.user_id > p_after)
    ORDER BY t.user_id
    LIMIT least(greatest(coalesce(p_limit, 500), 1), 1000)
  )
  SELECT u.user_id,
    (SELECT coalesce(sum(CASE WHEN upper(coalesce(t.currency, '')) = 'USD' THEN 0 ELSE coalesce(t.realized_pnl, 0) END), 0) FROM public.paper_trades t WHERE t.user_id = u.user_id),
    (SELECT coalesce(sum(CASE WHEN upper(coalesce(t.currency, '')) = 'USD' THEN coalesce(t.realized_pnl, 0) ELSE 0 END), 0) FROM public.paper_trades t WHERE t.user_id = u.user_id),
    coalesce((SELECT array_agg(m.milestone_key) FROM public.user_milestones m WHERE m.user_id = u.user_id), '{}'::text[])
  FROM u ORDER BY u.user_id;
$fn$;

-- Milestones (portfolio value): keyset page with DB-side balance + position totals.
CREATE OR REPLACE FUNCTION public.milestone_portfolio_candidates(p_after uuid, p_limit integer)
RETURNS TABLE(user_id uuid, bal_native numeric, bal_usd numeric, pos_native numeric, pos_usd numeric, existing_keys text[])
LANGUAGE sql STABLE SET search_path = public AS $fn$
  WITH u AS (
    SELECT x.user_id FROM (
      SELECT b.user_id FROM public.portfolio_balance b
      UNION
      SELECT pp.user_id FROM public.paper_positions pp
    ) x
    WHERE x.user_id IS NOT NULL AND (p_after IS NULL OR x.user_id > p_after)
    ORDER BY x.user_id
    LIMIT least(greatest(coalesce(p_limit, 500), 1), 1000)
  )
  SELECT u.user_id,
    (SELECT coalesce(sum(CASE WHEN upper(coalesce(b.currency, '')) = 'USD' THEN 0 ELSE coalesce(b.balance, 0) END), 0) FROM public.portfolio_balance b WHERE b.user_id = u.user_id),
    (SELECT coalesce(sum(CASE WHEN upper(coalesce(b.currency, '')) = 'USD' THEN coalesce(b.balance, 0) ELSE 0 END), 0) FROM public.portfolio_balance b WHERE b.user_id = u.user_id),
    (SELECT coalesce(sum(CASE WHEN upper(coalesce(pp.currency, '')) = 'USD' THEN 0 ELSE coalesce(pp.current_price, pp.entry_price, 0) * coalesce(pp.quantity, 0) END), 0) FROM public.paper_positions pp WHERE pp.user_id = u.user_id),
    (SELECT coalesce(sum(CASE WHEN upper(coalesce(pp.currency, '')) = 'USD' THEN coalesce(pp.current_price, pp.entry_price, 0) * coalesce(pp.quantity, 0) ELSE 0 END), 0) FROM public.paper_positions pp WHERE pp.user_id = u.user_id),
    coalesce((SELECT array_agg(m.milestone_key) FROM public.user_milestones m WHERE m.user_id = u.user_id), '{}'::text[])
  FROM u ORDER BY u.user_id;
$fn$;

-- Market sessions: keyset page of users with notifications on.
CREATE OR REPLACE FUNCTION public.market_session_users(p_after uuid, p_limit integer)
RETURNS TABLE(user_id uuid, user_timezone text, selected_notification_markets text[], market_schedule_preferences jsonb)
LANGUAGE sql STABLE SET search_path = public AS $fn$
  SELECT np.user_id, np.user_timezone, np.selected_notification_markets, np.market_schedule_preferences
  FROM public.notification_preferences np
  WHERE np.notifications_enabled IS TRUE AND (p_after IS NULL OR np.user_id > p_after)
  ORDER BY np.user_id
  LIMIT least(greatest(coalesce(p_limit, 500), 1), 1000);
$fn$;

DO $g$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'notif_eligible_devices(text,text,uuid,integer)',
    'watchlist_alert_symbols()',
    'watchlist_mover_subscribers(text[],uuid,integer)',
    'portfolio_alert_symbols()',
    'portfolio_mover_holders(text[],uuid,integer)',
    'milestone_profit_candidates(timestamptz,timestamptz,uuid,integer)',
    'milestone_portfolio_candidates(uuid,integer)',
    'market_session_users(uuid,integer)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $g$;
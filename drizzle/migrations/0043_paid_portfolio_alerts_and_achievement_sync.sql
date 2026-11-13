-- 1) Achievements sync to the server only for paid plans.
ALTER FUNCTION public.claim_achievement(text) RENAME TO claim_achievement_verified;
REVOKE EXECUTE ON FUNCTION public.claim_achievement_verified(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_achievement_verified(text) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_achievement(_achievement_id text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN 'forbidden';
  END IF;
  -- Free plans keep achievements on the device; they sync after an upgrade.
  IF public.effective_paid_plan(auth.uid()) = 'starter' THEN
    RETURN 'not_paid';
  END IF;
  RETURN public.claim_achievement_verified(_achievement_id);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.claim_achievement(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_achievement(text) TO authenticated, service_role;

-- 2) Portfolio mover alerts target paid plans only.
CREATE OR REPLACE FUNCTION public.portfolio_alert_symbols()
RETURNS TABLE(symbol text, kind text)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  SELECT DISTINCT h.symbol, h.kind FROM (
    SELECT pp.user_id, pp.symbol, CASE WHEN pp.market = 'crypto' THEN 'crypto' ELSE 'stock' END AS kind FROM public.paper_positions pp
    UNION ALL
    SELECT sh.user_id, sh.symbol, CASE WHEN sh.asset_type = 'crypto' THEN 'crypto' ELSE 'stock' END FROM public.sip_holdings sh
  ) h
  JOIN public.notification_preferences np
    ON np.user_id = h.user_id AND np.notifications_enabled IS TRUE AND np.portfolio_updates IS TRUE
  WHERE h.symbol IS NOT NULL AND h.symbol <> ''
    AND public.effective_paid_plan(h.user_id) <> 'starter';
$function$;

CREATE OR REPLACE FUNCTION public.portfolio_mover_holders(p_symbols text[], p_after uuid, p_limit integer)
RETURNS TABLE(user_id uuid, markets text[], tz text, holdings jsonb)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  WITH ids AS MATERIALIZED (
    SELECT u.user_id, np.selected_notification_markets
    FROM (
      SELECT pp.user_id FROM public.paper_positions pp
       WHERE pp.symbol = ANY (p_symbols) AND (p_after IS NULL OR pp.user_id > p_after)
      UNION
      SELECT sh.user_id FROM public.sip_holdings sh
       WHERE sh.symbol = ANY (p_symbols) AND (p_after IS NULL OR sh.user_id > p_after)
    ) u
    JOIN public.notification_preferences np
      ON np.user_id = u.user_id AND np.notifications_enabled IS TRUE AND np.portfolio_updates IS TRUE
    WHERE public.effective_paid_plan(u.user_id) <> 'starter'
    ORDER BY u.user_id
    LIMIT least(greatest(coalesce(p_limit, 500), 1), 1000)
  ), h AS (
    SELECT pp.user_id, pp.symbol, CASE WHEN pp.market = 'crypto' THEN 'crypto' ELSE 'stock' END AS kind
      FROM public.paper_positions pp JOIN ids i ON i.user_id = pp.user_id WHERE pp.symbol = ANY (p_symbols)
    UNION
    SELECT sh.user_id, sh.symbol, CASE WHEN sh.asset_type = 'crypto' THEN 'crypto' ELSE 'stock' END
      FROM public.sip_holdings sh JOIN ids i ON i.user_id = sh.user_id WHERE sh.symbol = ANY (p_symbols)
  )
  SELECT i.user_id, i.selected_notification_markets,
         coalesce(nullif(p.notification_timezone, ''), 'Asia/Kolkata'),
         jsonb_agg(jsonb_build_object('symbol', h.symbol, 'kind', h.kind))
  FROM ids i
  JOIN h ON h.user_id = i.user_id
  LEFT JOIN public.profiles p ON p.id = i.user_id
  GROUP BY i.user_id, i.selected_notification_markets, p.notification_timezone
  ORDER BY i.user_id;
$function$;

-- 3) Crypto daily slots fire only when explicitly switched on (matches Settings).
CREATE OR REPLACE FUNCTION public.market_session_due_users(p_conds jsonb, p_after uuid, p_limit integer)
RETURNS TABLE(user_id uuid, user_timezone text, selected_notification_markets text[], market_schedule_preferences jsonb)
LANGUAGE plpgsql
STABLE
SET search_path TO 'public'
AS $function$
DECLARE
  c record;
  preds text[] := '{}';
  lim int := least(greatest(coalesce(p_limit, 500), 1), 1000);
BEGIN
  FOR c IN SELECT * FROM jsonb_to_recordset(coalesce(p_conds, '[]'::jsonb)) AS k(kind text, market text, pref text) LOOP
    IF c.market IS NULL OR c.pref IS NULL OR c.market !~ '^[A-Z]{2,6}$' OR c.pref !~ '^[a-z0-9_]{1,40}$' THEN
      RAISE EXCEPTION 'invalid condition %', row_to_json(c);
    END IF;
    IF c.kind = 'stock' THEN
      preds := preds || format('(np.selected_notification_markets @> ARRAY[%L]::text[] AND np.market_schedule_preferences @> %L::jsonb)',
        c.market, jsonb_build_object(c.market, jsonb_build_object(c.pref, true)));
    ELSIF c.kind = 'crypto' THEN
      preds := preds || format('(np.selected_notification_markets @> ARRAY[''CRYPTO'']::text[] AND np.market_schedule_preferences @> %L::jsonb)',
        jsonb_build_object('CRYPTO', jsonb_build_object(c.pref, true)));
    ELSE
      RAISE EXCEPTION 'invalid condition kind %', c.kind;
    END IF;
  END LOOP;
  IF array_length(preds, 1) IS NULL THEN RETURN; END IF;
  RETURN QUERY EXECUTE format(
    'SELECT np.user_id, np.user_timezone, np.selected_notification_markets, np.market_schedule_preferences
       FROM public.notification_preferences np
      WHERE np.notifications_enabled IS TRUE AND ($1::uuid IS NULL OR np.user_id > $1) AND (%s)
      ORDER BY np.user_id LIMIT $2', array_to_string(preds, ' OR '))
  USING p_after, lim;
END;
$function$;

-- 4) Lean default schedule for new preference rows.
ALTER TABLE public.notification_preferences
  ALTER COLUMN selected_notification_markets SET DEFAULT ARRAY['IN'::text, 'CRYPTO'::text],
  ALTER COLUMN market_schedule_preferences SET DEFAULT jsonb_build_object(
    'IN', jsonb_build_object('pre_open_15', false, 'open', true, 'post_open_30', false, 'hourly', false, 'midday', true, 'pre_close_60', false, 'close', false, 'eod_summary', true),
    'US', jsonb_build_object('pre_open_15', false, 'open', true, 'post_open_30', false, 'hourly', false, 'midday', false, 'pre_close_60', false, 'close', false, 'eod_summary', true),
    'CRYPTO', jsonb_build_object('morning_brief', false, 'midday', false, 'eod_summary', true));
COMMENT ON COLUMN public.notification_preferences.market_insights IS 'DEPRECATED: top gainers and crypto movers digests were removed; no job reads this column.';
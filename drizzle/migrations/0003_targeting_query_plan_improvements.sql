-- 1) Market-session due users: same semantics, but each condition becomes a
-- jsonb containment / array-overlap predicate instead of a per-row
-- jsonb_to_recordset subplan (measured ~6x cheaper per row at 100k users).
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
    ELSIF c.kind = 'sub' THEN
      preds := preds || format('(np.selected_notification_markets @> ARRAY[''CRYPTO'']::text[] AND np.market_schedule_preferences @> %L::jsonb)',
        jsonb_build_object(c.market, jsonb_build_object(c.pref, true)));
    ELSIF c.kind = 'crypto' THEN
      preds := preds || format('(np.selected_notification_markets @> ARRAY[''CRYPTO'']::text[] AND NOT coalesce(np.market_schedule_preferences @> %L::jsonb, false))',
        jsonb_build_object('CRYPTO', jsonb_build_object(c.pref, false)));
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
REVOKE ALL ON FUNCTION public.market_session_due_users(jsonb, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.market_session_due_users(jsonb, uuid, integer) TO service_role;

-- 2) Watchlist mover subscribers, two-step page: pick the next page of user
-- ids straight from the (symbol, user_id) index, then join preferences and
-- aggregate symbols only for that page. Every page id is returned with an
-- eligible flag so the caller's keyset cursor never stalls on ineligible users.
CREATE OR REPLACE FUNCTION public.watchlist_mover_subscribers_page(p_symbols text[], p_after uuid, p_limit integer)
 RETURNS TABLE(user_id uuid, eligible boolean, symbols text[])
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH ids AS (
    SELECT DISTINCT w.user_id FROM public.user_watchlist w
    WHERE upper(btrim(w.symbol)) = ANY (p_symbols)
      AND (p_after IS NULL OR w.user_id > p_after)
    ORDER BY w.user_id
    LIMIT least(greatest(coalesce(p_limit, 500), 1), 1000)
  )
  SELECT i.user_id,
         coalesce(np.notifications_enabled IS TRUE AND np.watchlist_alerts IS TRUE, false),
         CASE WHEN np.notifications_enabled IS TRUE AND np.watchlist_alerts IS TRUE THEN
           (SELECT array_agg(DISTINCT upper(btrim(w2.symbol))) FROM public.user_watchlist w2
             WHERE w2.user_id = i.user_id AND upper(btrim(w2.symbol)) = ANY (p_symbols))
         END
  FROM ids i
  LEFT JOIN public.notification_preferences np ON np.user_id = i.user_id
  ORDER BY i.user_id;
$function$;
REVOKE ALL ON FUNCTION public.watchlist_mover_subscribers_page(text[], uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.watchlist_mover_subscribers_page(text[], uuid, integer) TO service_role;
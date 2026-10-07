-- Pre-filter for notify-market-sessions: returns only users whose saved
-- schedule matches a slot that is due now. Slots are anchored to exchange/IST
-- clocks, so "due" is a pure preference predicate. The edge function still
-- applies its full per-user logic to these rows (superset-safe).
-- p_conds: [{"kind":"stock"|"crypto"|"sub","market":"IN"|"US"|"CRYPTO","pref":"<slot id>|hourly"}]
CREATE OR REPLACE FUNCTION public.market_session_due_users(p_conds jsonb, p_after uuid, p_limit integer)
 RETURNS TABLE(user_id uuid, user_timezone text, selected_notification_markets text[], market_schedule_preferences jsonb)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  SELECT np.user_id, np.user_timezone, np.selected_notification_markets, np.market_schedule_preferences
  FROM public.notification_preferences np
  WHERE np.notifications_enabled IS TRUE
    AND (p_after IS NULL OR np.user_id > p_after)
    AND EXISTS (
      SELECT 1 FROM jsonb_to_recordset(coalesce(p_conds, '[]'::jsonb)) AS c(kind text, market text, pref text)
      WHERE (c.kind = 'stock' AND c.market = ANY(coalesce(np.selected_notification_markets, '{}'))
               AND (np.market_schedule_preferences -> c.market ->> c.pref) = 'true')
         OR (c.kind = 'sub' AND 'CRYPTO' = ANY(coalesce(np.selected_notification_markets, '{}'))
               AND (np.market_schedule_preferences -> c.market ->> c.pref) = 'true')
         OR (c.kind = 'crypto' AND 'CRYPTO' = ANY(coalesce(np.selected_notification_markets, '{}'))
               AND coalesce(np.market_schedule_preferences -> 'CRYPTO' ->> c.pref, 'true') <> 'false')
    )
  ORDER BY np.user_id
  LIMIT least(greatest(coalesce(p_limit, 500), 1), 1000);
$function$;

REVOKE ALL ON FUNCTION public.market_session_due_users(jsonb, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.market_session_due_users(jsonb, uuid, integer) TO service_role;
-- 1) Portfolio mover holders: page affected eligible user ids first, then aggregate holdings only for that page.
CREATE OR REPLACE FUNCTION public.portfolio_mover_holders(p_symbols text[], p_after uuid, p_limit integer)
 RETURNS TABLE(user_id uuid, markets text[], tz text, holdings jsonb)
 LANGUAGE sql STABLE SET search_path TO 'public'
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

-- 2) Atomic broadcast claim (lease + owner token).
ALTER TABLE public.push_alerts ADD COLUMN IF NOT EXISTS claim_token uuid;
ALTER TABLE public.push_alerts ADD COLUMN IF NOT EXISTS claimed_at timestamptz;
CREATE INDEX IF NOT EXISTS push_alerts_updated_idx ON public.push_alerts (updated_at);

ALTER TABLE public.push_deliveries DROP CONSTRAINT IF EXISTS push_deliveries_status_check;
ALTER TABLE public.push_deliveries ADD CONSTRAINT push_deliveries_status_check
  CHECK (status = ANY (ARRAY['sent','failed','stale','permanent']));

CREATE OR REPLACE FUNCTION public.push_alert_claim(p_key text, p_category text, p_token uuid, p_max_attempts integer, p_lease_seconds integer)
 RETURNS TABLE(claimed boolean, reason text, attempts integer)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE n int; a int; s text;
BEGIN
  INSERT INTO public.push_alerts (alert_key, category, status, attempts, claim_token, claimed_at)
  VALUES (p_key, p_category, 'in_progress', 1, p_token, now())
  ON CONFLICT (alert_key) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 1 THEN RETURN QUERY SELECT true, 'new'::text, 1; RETURN; END IF;

  -- Row lock + re-check: concurrent claimers serialize here; only one matches.
  UPDATE public.push_alerts pa
     SET status = 'in_progress', attempts = pa.attempts + 1, claim_token = p_token,
         claimed_at = now(), updated_at = now()
   WHERE pa.alert_key = p_key
     AND pa.attempts < p_max_attempts
     AND (pa.status IN ('failed', 'partial')
          OR (pa.status = 'in_progress'
              AND coalesce(pa.claimed_at, pa.updated_at) < now() - make_interval(secs => p_lease_seconds)))
  RETURNING pa.attempts INTO a;
  IF FOUND THEN RETURN QUERY SELECT true, 'resumed'::text, a; RETURN; END IF;

  SELECT pa.status, pa.attempts INTO s, a FROM public.push_alerts pa WHERE pa.alert_key = p_key;
  RETURN QUERY SELECT false,
    CASE WHEN s = 'completed' THEN 'dedup'
         WHEN a >= p_max_attempts THEN 'retry_limit'
         ELSE 'concurrent_send_in_progress' END, a;
END;
$function$;
REVOKE ALL ON FUNCTION public.push_alert_claim(text, text, uuid, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.push_alert_claim(text, text, uuid, integer, integer) TO service_role;

-- 3) Bounded retention: tracked alerts (and their deliveries via FK cascade) older than 30 days.
CREATE OR REPLACE FUNCTION public.cleanup_push_delivery_retention(p_batch integer DEFAULT 200, p_max_batches integer DEFAULT 20)
 RETURNS integer
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE total int := 0; n int; i int := 0;
BEGIN
  LOOP
    i := i + 1;
    EXIT WHEN i > p_max_batches;
    DELETE FROM public.push_alerts
     WHERE alert_key IN (
       SELECT alert_key FROM public.push_alerts
        WHERE updated_at < now() - interval '30 days' AND status <> 'in_progress'
        ORDER BY updated_at LIMIT greatest(p_batch, 1));
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
    EXIT WHEN n < greatest(p_batch, 1);
  END LOOP;
  RETURN total;
END;
$function$;
REVOKE ALL ON FUNCTION public.cleanup_push_delivery_retention(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_push_delivery_retention(integer, integer) TO service_role;

-- Runs inside the existing daily diagnostic-retention job (no new schedule).
CREATE OR REPLACE FUNCTION public.cleanup_diagnostic_retention()
 RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  DELETE FROM public.profile_onboarding_audit WHERE created_at < now() - interval '30 days';
  DELETE FROM public.app_update_events      WHERE created_at < now() - interval '30 days';
  DELETE FROM public.analytics_events       WHERE occurred_at < now() - interval '60 days';
  PERFORM public.cleanup_push_delivery_retention();
END;
$function$;

COMMENT ON TABLE public.pending_push_notifications IS 'DEPRECATED: no worker ever processed this queue; send-push no longer writes to it (transient failures are retried inline once, tracked broadcasts resume via push_deliveries).';
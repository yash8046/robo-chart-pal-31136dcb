-- 1. Price alerts live on the server. They were kept on the device and only looked at while
--    the chart of that very symbol was open.
-- 2. Job watch-prices: every minute while there is an active alert or a waiting crypto order.
-- 3. Job notify-plan-expiry: once a day while a plan is about to end.
-- 4. The inbox text of a filled stock order: what happened, in the currency of the order.
-- 5. Switch market_notices_enabled, off: this backend has no job for market times and learning
--    tips, so the app hides their settings. Turn it on in Admin when those jobs exist.
-- 6. "All notifications" off also stops messages that go to everybody.
-- Safe to run twice.
-- APPLYING THIS FILE SWITCHES THE TWO JOBS ON. Deploy send-push, watch-prices and
-- notify-plan-expiry first.
--
-- Undo: SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname IN ('watch-prices','notify-plan-expiry');

CREATE TABLE IF NOT EXISTS public.price_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('stock', 'crypto')),
  symbol text NOT NULL CHECK (symbol ~ '^[A-Za-z0-9^&._=%-]{1,40}$'),
  condition text NOT NULL CHECK (condition IN ('above', 'below')),
  price numeric NOT NULL CHECK (price > 0),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 24),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'triggered')),
  created_at timestamptz NOT NULL DEFAULT now(),
  triggered_at timestamptz,
  triggered_price numeric
);
COMMENT ON COLUMN public.price_alerts.price IS 'In the currency of the exchange: rupees for Indian shares, dollars for US shares and crypto';
COMMENT ON COLUMN public.price_alerts.label IS 'The level as the user saw it when setting it, for example ₹3,400.00';
CREATE INDEX IF NOT EXISTS price_alerts_active_idx ON public.price_alerts (created_at) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS price_alerts_user_idx ON public.price_alerts (user_id, created_at DESC);

ALTER TABLE public.price_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.price_alerts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.price_alerts TO authenticated;
GRANT ALL ON public.price_alerts TO service_role;
DROP POLICY IF EXISTS "Users read own price alerts" ON public.price_alerts;
CREATE POLICY "Users read own price alerts" ON public.price_alerts FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users add own price alerts" ON public.price_alerts;
CREATE POLICY "Users add own price alerts" ON public.price_alerts FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND status = 'active' AND triggered_at IS NULL AND triggered_price IS NULL);
DROP POLICY IF EXISTS "Users delete own price alerts" ON public.price_alerts;
CREATE POLICY "Users delete own price alerts" ON public.price_alerts FOR DELETE TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Banned users blocked" ON public.price_alerts;
CREATE POLICY "Banned users blocked" ON public.price_alerts AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.not_banned(auth.uid())) WITH CHECK (public.not_banned(auth.uid()));

CREATE OR REPLACE FUNCTION public.price_alerts_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('price_alerts:' || NEW.user_id::text));
  IF (SELECT count(*) FROM public.price_alerts WHERE user_id = NEW.user_id AND status = 'active') >= 50 THEN
    RAISE EXCEPTION 'price_alert_limit' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.price_alerts_limit() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS price_alerts_limit ON public.price_alerts;
CREATE TRIGGER price_alerts_limit BEFORE INSERT ON public.price_alerts FOR EACH ROW EXECUTE FUNCTION public.price_alerts_limit();

-- Amount as the app writes it: ₹12,34,567.00 or $1,234.00.
CREATE OR REPLACE FUNCTION public.notice_money(_inr numeric, _currency text, _fx numeric)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $function$
  WITH a AS (SELECT _currency = 'USD' AND _fx BETWEEN 50 AND 200 AS usd),
  v AS (SELECT usd, abs(round(CASE WHEN usd THEN _inr / _fx ELSE _inr END, 2)) AS n FROM a),
  t AS (SELECT usd, trunc(n)::text AS whole, right(n::text, 3) AS cents, n FROM v)
  SELECT CASE WHEN _inr < 0 THEN '-' ELSE '' END || CASE
    WHEN usd THEN '$' || to_char(n, 'FM999,999,999,990.00')
    WHEN length(whole) <= 3 THEN '₹' || whole || cents
    ELSE '₹' || reverse(regexp_replace(reverse(left(whole, -3)), '(\d{2})(?=\d)', '\1,', 'g')) || ',' || right(whole, 3) || cents
  END FROM t;
$function$;
REVOKE ALL ON FUNCTION public.notice_money(numeric, text, numeric) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.log_limit_order_fill_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  is_leg boolean := NEW.order_category IN ('stop_loss', 'target');
  notice_key text := CASE WHEN NEW.order_category IN ('stop_loss', 'target') THEN 'bracket_fill:' ELSE 'limit_fill:' END || NEW.id::text;
  fill numeric := COALESCE(NEW.avg_fill_price, NEW.executed_price, NEW.limit_price);
BEGIN
  IF NEW.status <> 'filled' OR OLD.status = 'filled' THEN RETURN NEW; END IF;
  -- The push of the same order uses the same key, see execute-limit-orders.
  INSERT INTO public.notifications (user_id, category, title, body, data)
  SELECT NEW.user_id,
    CASE NEW.order_category WHEN 'stop_loss' THEN 'stop_loss_hit' WHEN 'target' THEN 'take_profit_hit' ELSE 'limit_filled' END,
    CASE NEW.order_category WHEN 'stop_loss' THEN 'Stop-loss reached: ' WHEN 'target' THEN 'Target reached: ' ELSE 'Order filled: ' END
      || COALESCE(NULLIF(NEW.stock_name, ''), regexp_replace(NEW.symbol, '\.(NS|BO)$', '')),
    CASE WHEN NEW.side = 'sell' THEN 'Sold ' ELSE 'Bought ' END || trim_scale(NEW.quantity::numeric)::text
      || ' at ' || public.notice_money(fill, NEW.price_currency, NEW.fx_rate_at_placement) || '. Practice trade.',
    jsonb_build_object(
      'type', CASE WHEN is_leg THEN 'bracket_order_filled' ELSE 'limit_order_filled' END,
      'symbol', NEW.symbol, 'orderId', NEW.id::text, 'price', fill::text,
      'dedupe_key', notice_key, 'url', '/stock/' || NEW.symbol)
  WHERE NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.user_id = NEW.user_id AND n.data->>'dedupe_key' = notice_key)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'log_limit_order_fill_notification failed: %', SQLERRM; -- a message never stops an order
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.notif_eligible_devices(p_col text, p_market text, p_after uuid, p_limit integer)
RETURNS TABLE(user_id uuid, first_name text, token_id uuid, token text, platform text)
LANGUAGE plpgsql
STABLE
SET search_path TO 'public'
AS $function$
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
        AND np.notifications_enabled IS NOT FALSE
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
$function$;
REVOKE ALL ON FUNCTION public.notif_eligible_devices(text, text, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notif_eligible_devices(text, text, uuid, integer) TO service_role;

INSERT INTO public.feature_flags (key, name, description, category, enabled)
VALUES ('market_notices_enabled', 'Market times and learning tips', 'Shows the settings for market open, close, summaries and learning tips. Turn on only when the jobs for them run on this backend.', 'notifications', false)
ON CONFLICT (key) DO NOTHING;

DO $do$
DECLARE base text; job record;
BEGIN
  SELECT regexp_replace(callback_url, '/fno-check-orders/?$', '') INTO base
    FROM public.fno_order_worker_config WHERE callback_url ~ '/fno-check-orders/?$' LIMIT 1;
  IF base IS NULL THEN
    RAISE EXCEPTION 'fno_order_worker_config.callback_url is not set, so the project address is unknown';
  END IF;
  IF COALESCE(length(public.get_cron_secret()), 0) < 16 THEN
    RAISE EXCEPTION 'api_settings.cron_secret is missing, the functions would refuse the jobs';
  END IF;
  FOR job IN SELECT * FROM (VALUES
    ('watch-prices', '* * * * *', 'watch-prices',
      $w$SELECT 1 FROM public.price_alerts WHERE status = 'active' UNION ALL SELECT 1 FROM public.crypto_limit_orders WHERE status = 'pending'$w$),
    ('notify-plan-expiry', '30 3 * * *', 'notify-plan-expiry',
      $w$SELECT 1 FROM public.user_entitlements WHERE status = 'active' AND plan <> 'starter' AND current_period_end > now() - interval '1 day' AND current_period_end <= now() + interval '3 days'$w$)
  ) AS j(name, schedule, function_name, needed)
  LOOP
    PERFORM cron.schedule(job.name, job.schedule, format($cmd$
      SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.get_cron_secret()),
        body := '{}'::jsonb,
        timeout_milliseconds := 55000
      ) WHERE EXISTS (%s);
    $cmd$, base || '/' || job.function_name, job.needed));
  END LOOP;
END $do$;

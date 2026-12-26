-- Days with their own trading hours, such as Muhurat trading on Diwali, a half day in New York or a
-- commodity evening on an NSE holiday. App and functions read this list next to trading_holidays.
-- 1. Table special_sessions. 2. NSE holidays 2027 as announced (circular NSE/FAOP/78112): Muharram is
-- on 16 June, not on 15 June. 3. The F&O order and GTT jobs also run during a special session.
-- Safe to run twice. Sends nothing. The functions work with and without the table.
--
-- Undo: DROP TABLE public.special_sessions; then run the functions of 20261224160000 (schedule) and
--       20261225100000 (hours) again.

CREATE TABLE IF NOT EXISTS public.special_sessions (
  segment text NOT NULL CHECK (segment IN ('IN', 'FNO', 'MCX', 'US')),
  session_date date NOT NULL,
  opens time NOT NULL,
  closes time NOT NULL,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  PRIMARY KEY (segment, session_date),
  CHECK (opens < closes)
);
COMMENT ON TABLE public.special_sessions IS 'Trading hours that replace the usual ones on one day, in the local time of the exchange. IN = NSE and BSE shares, FNO = their derivatives, MCX = commodities, US = US shares.';
ALTER TABLE public.special_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.special_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.special_sessions TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.special_sessions TO authenticated;
GRANT ALL ON public.special_sessions TO service_role;
DROP POLICY IF EXISTS "Anyone reads special sessions" ON public.special_sessions;
DROP POLICY IF EXISTS "Admins insert special sessions" ON public.special_sessions;
DROP POLICY IF EXISTS "Admins update special sessions" ON public.special_sessions;
DROP POLICY IF EXISTS "Admins delete special sessions" ON public.special_sessions;
CREATE POLICY "Anyone reads special sessions" ON public.special_sessions FOR SELECT USING (true);
CREATE POLICY "Admins insert special sessions" ON public.special_sessions FOR INSERT TO authenticated WITH CHECK (public.is_admin(auth.uid()));
CREATE POLICY "Admins update special sessions" ON public.special_sessions FOR UPDATE TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));
CREATE POLICY "Admins delete special sessions" ON public.special_sessions FOR DELETE TO authenticated USING (public.is_admin(auth.uid()));

-- NSE and BSE holidays 2027, now official.
UPDATE public.trading_holidays h SET holiday_date = date '2027-06-16'
 WHERE h.holiday_date = date '2027-06-15' AND h.name LIKE 'Muharram%'
   AND NOT EXISTS (SELECT 1 FROM public.trading_holidays o WHERE o.holiday_date = date '2027-06-16' AND o.exchange = h.exchange);
UPDATE public.trading_holidays SET name = replace(name, ' — provisional', '')
 WHERE holiday_date BETWEEN date '2027-01-01' AND date '2027-12-31' AND name LIKE '% — provisional';
UPDATE public.trading_holidays SET name = 'Diwali Laxmi Pujan' WHERE holiday_date = date '2027-10-29' AND name = 'Diwali';

-- An Indian derivatives session of the list is running, the minute after its end included.
CREATE OR REPLACE FUNCTION public.fno_special_session_now()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.special_sessions s, (SELECT now() AT TIME ZONE 'Asia/Kolkata' AS t) l
     WHERE s.segment IN ('FNO', 'MCX')
       AND l.t >= s.session_date + s.opens AND l.t < s.session_date + s.closes + interval '2 minutes');
$function$;

CREATE OR REPLACE FUNCTION public.fno_dispatch_order_tick()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE local_time timestamp := now() AT TIME ZONE 'Asia/Kolkata'; endpoint text; request_id bigint;
BEGIN
  PERFORM public.fno_sync_order_schedule();
  IF NOT public.fno_special_session_now() THEN
    IF extract(isodow FROM local_time) > 5 OR local_time::time < time '09:00' OR local_time::time >= time '23:56' THEN RETURN NULL; END IF;
    -- The minute after the close ends the day orders.
    IF (local_time::time < time '09:15' OR local_time::time >= time '15:46')
       AND NOT EXISTS (SELECT 1 FROM public.fno_orders o WHERE o.status IN ('pending', 'open') AND public.fno_evening_instrument(o.instrument)) THEN
      RETURN NULL;
    END IF;
    IF EXISTS (SELECT 1 FROM public.trading_holidays WHERE holiday_date = local_time::date AND exchange IN ('NSE', 'BSE') AND is_full_day) THEN RETURN NULL; END IF;
  END IF;
  SELECT callback_url INTO endpoint FROM public.fno_order_worker_config WHERE id = true;
  IF endpoint IS NULL THEN RETURN NULL; END IF;
  SELECT net.http_post(
    url := endpoint,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.get_cron_secret()),
    body := '{}'::jsonb,
    timeout_milliseconds := 50000
  ) INTO request_id;
  RETURN request_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fno_sync_order_schedule()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE needed boolean; jid bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('fno_order_schedule'));
  SELECT EXISTS(SELECT 1 FROM public.fno_orders WHERE status IN ('pending','open'))
      OR EXISTS(SELECT 1 FROM public.fno_order_events WHERE status IN ('pending','sending') AND attempts < 3) INTO needed;
  SELECT jobid INTO jid FROM cron.job WHERE jobname = 'fno-check-orders';
  IF needed AND jid IS NULL AND EXISTS(SELECT 1 FROM public.fno_order_worker_config WHERE callback_url IS NOT NULL) THEN
    -- 03:00 to 18:59 UTC covers 09:00 to 23:56 IST. Every day, because a special session can be on a
    -- weekend; the function itself checks the day and the minute.
    PERFORM cron.schedule('fno-check-orders', '* 3-18 * * *', 'SELECT public.fno_dispatch_order_tick();');
  ELSIF NOT needed AND jid IS NOT NULL THEN
    PERFORM cron.unschedule(jid);
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.gtt_sync_eval_schedule()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE needed boolean; jid bigint; endpoint text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('gtt_eval_schedule'));
  SELECT EXISTS(SELECT 1 FROM public.gtt_orders WHERE status = 'active') INTO needed;
  SELECT jobid INTO jid FROM cron.job WHERE jobname = 'gtt-eval';
  -- Each project calls its own functions.
  SELECT regexp_replace(callback_url, '/fno-check-orders/?$', '/gtt-eval') INTO endpoint
    FROM public.fno_order_worker_config WHERE callback_url ~ '/fno-check-orders/?$' LIMIT 1;
  IF needed AND jid IS NULL AND endpoint IS NOT NULL THEN
    PERFORM cron.schedule('gtt-eval', '* 3-18 * * *', format($job$
      SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.get_cron_secret()),
        body := '{}'::jsonb,
        timeout_milliseconds := 50000
      ) WHERE public.fno_special_session_now()
         OR (extract(isodow FROM now() AT TIME ZONE 'Asia/Kolkata') <= 5 AND (
              (now() AT TIME ZONE 'Asia/Kolkata')::time BETWEEN time '09:15' AND time '15:45'
           OR ((now() AT TIME ZONE 'Asia/Kolkata')::time BETWEEN time '09:00' AND time '23:55'
               AND EXISTS (SELECT 1 FROM public.gtt_orders g WHERE g.status = 'active' AND public.fno_evening_instrument(g.instrument)))));
    $job$, endpoint));
  ELSIF NOT needed AND jid IS NOT NULL THEN
    PERFORM cron.unschedule(jid);
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.fno_special_session_now(), public.fno_dispatch_order_tick(), public.fno_sync_order_schedule(), public.gtt_sync_eval_schedule() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fno_special_session_now(), public.fno_dispatch_order_tick(), public.fno_sync_order_schedule(), public.gtt_sync_eval_schedule() TO service_role;

-- Jobs that already run keep their old days otherwise.
DO $do$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('gtt-eval', 'fno-check-orders');
  PERFORM public.gtt_sync_eval_schedule();
  PERFORM public.fno_sync_order_schedule();
END;
$do$;

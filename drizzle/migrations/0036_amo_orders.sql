ALTER TABLE public.fno_orders ADD COLUMN is_amo boolean NOT NULL DEFAULT false;
ALTER TABLE public.fno_orders ADD COLUMN amo_status text CHECK (amo_status IN ('parked','released','rejected','expired','cancelled'));
ALTER TABLE public.fno_orders ADD COLUMN amo_group_id uuid;
ALTER TABLE public.fno_orders ADD COLUMN parked_session date;
ALTER TABLE public.fno_orders ADD COLUMN release_at timestamptz;
CREATE INDEX fno_amo_release_idx ON public.fno_orders (amo_status, release_at) WHERE amo_status = 'parked';

INSERT INTO public.feature_flags (key, name, description, category, enabled, value) VALUES
  ('amo_enabled', 'After-market orders', 'Park F&O practice orders placed while closed and release them at the next open', 'fno', true, 'null'::jsonb),
  ('amo_trading_kill', 'AMO kill switch', 'Pause new after-market orders', 'fno', false, 'null'::jsonb)
ON CONFLICT (key) DO NOTHING;

DO $$
DECLARE jid bigint;
BEGIN
  SELECT jobid INTO jid FROM cron.job WHERE jobname = 'amo-release';
  IF jid IS NOT NULL THEN PERFORM cron.unschedule(jid); END IF;
  -- 09:12 IST (03:42 UTC) pre-open release plus a 09:20 IST catch-up, Mon-Fri.
  PERFORM cron.schedule('amo-release', '42,50 3 * * 1-5', $job$
    SELECT net.http_post(
      url := 'https://wfqgedgfwyfnqporblww.supabase.co/functions/v1/amo-release',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.get_cron_secret()),
      body := '{}'::jsonb,
      timeout_milliseconds := 55000
    );
  $job$);
END $$;
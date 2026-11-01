-- Re-applies drizzle/migrations/0034_replay_historical_datasets.sql, which the migrator skipped (a later-dated migration had already been applied), so its columns and daily ingest job never reached the database.
ALTER TABLE public.replay_datasets ADD COLUMN IF NOT EXISTS underlying text;
ALTER TABLE public.replay_datasets ADD COLUMN IF NOT EXISTS interval_seconds integer CHECK (interval_seconds IS NULL OR interval_seconds IN (60, 300));
ALTER TABLE public.replay_datasets ADD COLUMN IF NOT EXISTS bar_count integer CHECK (bar_count IS NULL OR bar_count >= 0);
CREATE INDEX IF NOT EXISTS replay_datasets_underlying_date_idx ON public.replay_datasets (underlying, trading_date DESC);
CREATE INDEX IF NOT EXISTS replay_sessions_owner_dataset_idx ON public.replay_sessions (user_id, dataset_id, updated_at DESC);
COMMENT ON COLUMN public.replay_datasets.underlying IS 'F&O underlying symbol for underlying-v1 payloads (real candles; derivative bars derived with live specs).';

DO $$
DECLARE jid bigint;
BEGIN
  SELECT jobid INTO jid FROM cron.job WHERE jobname = 'fno-replay-ingest-daily';
  IF jid IS NOT NULL THEN PERFORM cron.unschedule(jid); END IF;
  -- 16:05 IST (10:35 UTC), Monday-Friday.
  PERFORM cron.schedule('fno-replay-ingest-daily', '35 10 * * 1-5', $job$
    SELECT net.http_post(
      url := 'https://wfqgedgfwyfnqporblww.supabase.co/functions/v1/fno-replay-ingest',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.get_cron_secret()),
      body := '{}'::jsonb,
      timeout_milliseconds := 60000
    );
  $job$);
END $$;
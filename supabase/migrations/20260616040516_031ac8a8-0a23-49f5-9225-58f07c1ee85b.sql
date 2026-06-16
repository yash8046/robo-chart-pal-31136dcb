DO $$
DECLARE
  market_sessions_job_id integer;
BEGIN
  SELECT jobid INTO market_sessions_job_id
  FROM cron.job
  WHERE jobname = 'notify-market-sessions-every-30min'
  LIMIT 1;

  IF market_sessions_job_id IS NOT NULL THEN
    PERFORM cron.alter_job(
      job_id := market_sessions_job_id,
      schedule := '*/5 * * * *'
    );
  END IF;

  BEGIN
    PERFORM cron.unschedule('notify-opening-bell');
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  BEGIN
    PERFORM cron.unschedule('notify-closing-bell');
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
END $$;
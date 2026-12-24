-- Scheduled jobs wait long enough for the function they call. For both backends, safe to run twice.
--
-- net.http_post waits 5 seconds unless timeout_milliseconds is given. Many functions take longer.
-- They kept running and did their work, but the log said "Timeout of 5000 ms reached", which hid
-- real failures. Jobs that already name a timeout are not touched.
--
-- Only the text of a job changes; its schedule, name and on/off state stay. A job is left as it is,
-- with a warning, when its text is not one single net.http_post call.

DO $jobs$
DECLARE
  _job record;
  _command text;
BEGIN
  FOR _job IN
    SELECT jobid, jobname, command FROM cron.job
    WHERE command ~* 'net\.http_post\s*\(' AND command !~* 'timeout_milliseconds'
    ORDER BY jobid
  LOOP
    BEGIN
      IF (SELECT count(*) FROM regexp_matches(_job.command, 'net\.http_post\s*\(', 'gi')) <> 1
         OR _job.command !~* '^\s*select\s+net\.http_post\s*\(' OR _job.command !~* '\)\s*(as\s+\w+\s*)?;?\s*$' THEN
        RAISE EXCEPTION 'unexpected form';
      END IF;
      _command := regexp_replace(_job.command, '\s*\)\s*(as\s+\w+\s*)?;?\s*$', E',\n    timeout_milliseconds := 55000\n  ) \\1;', 'i');
      EXECUTE 'EXPLAIN ' || _command; -- checks the new text without running it
      PERFORM cron.alter_job(_job.jobid, command => _command);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Job % keeps its short timeout: %', _job.jobname, SQLERRM;
    END;
  END LOOP;
END $jobs$;

-- The two functions that send the email queue have the same gap. Their address stays as it is.
DO $email$
DECLARE
  _sig text;
  _def text;
BEGIN
  FOREACH _sig IN ARRAY ARRAY['public.email_queue_dispatch()', 'public.email_queue_wake()'] LOOP
    CONTINUE WHEN to_regprocedure(_sig) IS NULL;
    _def := pg_get_functiondef(to_regprocedure(_sig));
    CONTINUE WHEN position('timeout_milliseconds' IN _def) > 0;
    IF (length(_def) - length(replace(_def, $a$body := '{}'::jsonb$a$, ''))) / length($a$body := '{}'::jsonb$a$) <> 1 THEN
      RAISE EXCEPTION '% differs from the version this migration changes. Nothing was changed.', _sig;
    END IF;
    EXECUTE replace(_def, $a$body := '{}'::jsonb$a$, $b$body := '{}'::jsonb, timeout_milliseconds := 55000$b$);
  END LOOP;
END $email$;

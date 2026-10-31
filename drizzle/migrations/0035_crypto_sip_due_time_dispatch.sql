CREATE OR REPLACE FUNCTION public.arm_crypto_sip_dispatch()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $fn$
DECLARE due_at timestamptz; job bigint; command_template text; utc_due timestamptz; schedule_text text;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('crypto-sip-dispatch'));
 SELECT jobid INTO job FROM cron.job WHERE jobname='sip-crypto-due';
 IF job IS NOT NULL THEN PERFORM cron.unschedule(job); END IF;
 SELECT min(next_run_at) INTO due_at FROM public.sip_plans WHERE status='active' AND asset_type='crypto';
 IF due_at IS NULL THEN RETURN; END IF;
 SELECT command INTO command_template FROM cron.job WHERE jobname='sip-india-execution';
 IF command_template IS NULL THEN RAISE EXCEPTION 'Authenticated SIP command missing'; END IF;
 utc_due := date_trunc('minute',greatest(due_at,now()+interval '2 minutes')) AT TIME ZONE 'UTC';
 schedule_text := extract(minute from utc_due)::int||' '||extract(hour from utc_due)::int||' '||extract(day from utc_due)::int||' '||extract(month from utc_due)::int||' *';
 PERFORM cron.schedule('sip-crypto-due',schedule_text,
  'SELECT public.dispatch_due_crypto_sips();');
END $fn$;
CREATE OR REPLACE FUNCTION public.dispatch_due_crypto_sips()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $fn$
DECLARE job bigint; cmd text;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('crypto-sip-dispatch'));
 SELECT jobid INTO job FROM cron.job WHERE jobname='sip-crypto-due';
 IF job IS NOT NULL THEN PERFORM cron.unschedule(job); END IF;
 SELECT command INTO cmd FROM cron.job WHERE jobname='sip-india-execution';
 IF cmd IS NULL THEN RAISE EXCEPTION 'Authenticated SIP command missing'; END IF;
 EXECUTE replace(cmd,'cron-india','cron-crypto');
 -- One bounded recovery wake if the remote request dies before a plan update.
 PERFORM cron.schedule('sip-crypto-due',
  extract(minute from (now()+interval '15 minutes') AT TIME ZONE 'UTC')::int||' '||extract(hour from (now()+interval '15 minutes') AT TIME ZONE 'UTC')::int||' '||extract(day from (now()+interval '15 minutes') AT TIME ZONE 'UTC')::int||' '||extract(month from (now()+interval '15 minutes') AT TIME ZONE 'UTC')::int||' *',
  'SELECT public.arm_crypto_sip_dispatch();');
END $fn$;
CREATE OR REPLACE FUNCTION public.crypto_sip_schedule_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $fn$
BEGIN
 IF TG_OP='DELETE' THEN
  IF OLD.asset_type='crypto' THEN PERFORM public.arm_crypto_sip_dispatch(); END IF;
 ELSE
  IF NEW.asset_type='crypto' OR (TG_OP='UPDATE' AND OLD.asset_type='crypto') THEN PERFORM public.arm_crypto_sip_dispatch(); END IF;
 END IF;
 RETURN NULL;
END $fn$;
CREATE TRIGGER crypto_sip_schedule_changed AFTER INSERT OR DELETE OR UPDATE OF next_run_at,status,asset_type ON public.sip_plans FOR EACH ROW EXECUTE FUNCTION public.crypto_sip_schedule_changed();
REVOKE ALL ON FUNCTION public.arm_crypto_sip_dispatch(),public.dispatch_due_crypto_sips(),public.crypto_sip_schedule_changed() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.arm_crypto_sip_dispatch(),public.dispatch_due_crypto_sips(),public.crypto_sip_schedule_changed() TO service_role;
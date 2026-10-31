CREATE OR REPLACE FUNCTION public.enforce_sip_plan_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $fn$
DECLARE _plan text; _active_count integer; _limit integer;
BEGIN
 IF TG_OP='UPDATE' AND NEW.user_id=OLD.user_id AND (NEW.status<>'active' OR OLD.status='active') THEN RETURN NEW; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('sip-limit:'||NEW.user_id::text));
 SELECT COALESCE(e.plan,s.plan,'starter') INTO _plan FROM public.user_subscriptions s LEFT JOIN public.user_entitlements e ON e.user_id=s.user_id AND e.status IN ('active','grace') WHERE s.user_id=NEW.user_id LIMIT 1;
 _limit:=CASE COALESCE(_plan,'starter') WHEN 'starter' THEN 5 WHEN 'starter_plus' THEN 10 ELSE NULL END;
 IF _limit IS NOT NULL AND NEW.status='active' THEN
 SELECT count(*) INTO _active_count FROM public.sip_plans WHERE user_id=NEW.user_id AND status='active' AND id IS DISTINCT FROM NEW.id;
 IF _active_count>=_limit THEN RAISE EXCEPTION 'SIP plan limit reached for current plan.'; END IF;
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.enforce_sip_plan_limit() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_sip_plan_limit() TO service_role;
DO $fix$
DECLARE def text;
BEGIN
 SELECT pg_get_functiondef('public.admin_revenue_summary(boolean)'::regprocedure) INTO def;
 EXECUTE 'DROP FUNCTION public.admin_revenue_summary(boolean)';
 EXECUTE replace(def,'_include_test boolean DEFAULT false','_include_test boolean');
END $fix$;
REVOKE ALL ON FUNCTION public.admin_revenue_summary(boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_revenue_summary(boolean) TO authenticated,service_role;
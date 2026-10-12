-- KI-14: privileged SECURITY DEFINER functions become server-only (service_role / postgres).
-- All legitimate callers are Edge Functions using the service-role key, pg_cron (postgres),
-- or other SECURITY DEFINER functions owned by postgres, so they are unaffected.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN (
      -- Phase 1
      'mark_google_play_entitlement_state','record_abuse_event','auto_ban_user','claim_billing_events',
      -- Phase 2
      'check_ai_daily_token_quota','check_rate_limit','log_user_ip',
      -- Phase 3
      'expire_lapsed_plans','expire_overdue_subscriptions','allocate_daily_subscription_credits',
      'ensure_credit_balance','ai_analysis_reap_stale',
      'cleanup_diagnostic_retention','cleanup_old_notifications','delete_expired_notifications',
      'cleanup_pg_net_responses','cleanup_stock_quotes_cache','cleanup_cron_job_run_details',
      'cleanup_order_execution_events','resolve_user_price_country')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
  END LOOP;
END $$;

-- Phase 2: diagnostics keep working for signed-in admins only.
DO $$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.get_order_system_diagnostics()'::regprocedure);
  IF position('KI-14 admin guard' in d) = 0 THEN
    d := regexp_replace(d, '\mBEGIN\M',
      'BEGIN /* KI-14 admin guard */ IF auth.uid() IS NULL OR NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION ''forbidden'' USING ERRCODE = ''42501''; END IF;');
    EXECUTE d;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.get_order_system_diagnostics() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_order_system_diagnostics() TO authenticated, service_role;
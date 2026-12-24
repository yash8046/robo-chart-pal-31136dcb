-- Privileged functions that trust their caller must only be callable by the
-- server. Their EXECUTE grants were open to anon/authenticated on this project,
-- so anyone holding the public app key could read the cron secret, write
-- ledgers or record purchases. The app calls none of these directly.
-- RLS/plan helpers (has_role, is_admin, not_banned, current_plan_id, ...) stay callable.
DO $$
DECLARE _sig text;
BEGIN
  FOREACH _sig IN ARRAY ARRAY[
    'public.admin_revenue_summary()',
    'public.ai_analysis_entitle(uuid,public.ai_analysis_jobs,integer)',
    'public.ai_analysis_reap_stale(uuid,text)',
    'public.allocate_daily_credits_for_all()',
    'public.allocate_daily_subscription_credits(uuid)',
    'public.arm_crypto_sip_dispatch()',
    'public.auto_ban_user(uuid,text,text,jsonb)',
    'public.check_ai_daily_token_quota(uuid,integer,integer,integer)',
    'public.check_rate_limit(text,text,integer,integer)',
    'public.claim_billing_events(integer)',
    'public.claim_orphan_play_purchase(text,uuid)',
    'public.cleanup_ai_rate_limits()',
    'public.cleanup_cron_job_run_details()',
    'public.cleanup_diagnostic_retention()',
    'public.cleanup_expired_news()',
    'public.cleanup_old_notifications()',
    'public.cleanup_order_execution_events()',
    'public.cleanup_pg_net_responses()',
    'public.cleanup_push_delivery_retention(integer,integer)',
    'public.cleanup_stock_quotes_cache()',
    'public.delete_email(text,bigint)',
    'public.delete_expired_notifications()',
    'public.dispatch_due_crypto_sips()',
    'public.email_dispatch_claim(text,text,text,text,uuid,integer)',
    'public.email_dispatch_finish(text,uuid,text,text,text)',
    'public.email_queue_dispatch()',
    'public.enqueue_email(text,jsonb)',
    'public.ensure_credit_balance(uuid)',
    'public.ensure_user_account(uuid,text,text)',
    'public.expire_lapsed_plans()',
    'public.expire_overdue_subscriptions()',
    'public.fill_sip_sell_order(uuid,numeric)',
    'public.finalize_google_play_purchase(uuid,text,boolean,boolean)',
    'public.fno_claim_ingestion(text,uuid,integer)',
    'public.fno_claim_order_events(uuid,integer)',
    'public.fno_claim_order_tick(uuid)',
    'public.fno_commit_account(uuid,integer,jsonb,jsonb,jsonb)',
    'public.fno_commit_order_account(uuid,integer,jsonb,jsonb,jsonb,jsonb)',
    'public.fno_dispatch_order_tick()',
    'public.fno_finish_ingestion(text,uuid,jsonb,text,text,timestamp with time zone,integer,integer,integer,integer,text,boolean)',
    'public.fno_order_candidates(uuid,integer)',
    'public.fno_release_order_tick(uuid)',
    'public.fno_replace_discovery(text,jsonb)',
    'public.fno_settlement_candidates(uuid,integer)',
    'public.fno_sync_order_schedule()',
    'public.fno_sync_portfolio_balance(uuid)',
    'public.get_cron_secret()',
    'public.gtt_sync_eval_schedule()',
    'public.log_user_ip(uuid,text,text,text)',
    'public.mark_google_play_entitlement_state(uuid,text,text,text,text,timestamp with time zone,boolean,text)',
    'public.move_to_dlq(text,text,bigint,jsonb)',
    'public.process_google_play_payment(uuid,text,text,text,text,text,text,boolean,boolean,timestamp with time zone,integer,text,integer,integer,text,text,text,text,jsonb)',
    'public.process_google_play_payment(uuid,text,text,text,text,text,text,boolean,boolean,timestamp with time zone,integer,text,integer,integer,text,text,text,text,jsonb,timestamp with time zone)',
    'public.process_google_play_payment(uuid,text,text,text,text,text,text,boolean,boolean,timestamp with time zone,integer,text,integer,integer,text,text,text,text,jsonb,timestamp with time zone,integer)',
    'public.push_alert_claim(text,text,uuid,integer,integer)',
    'public.read_email_batch(text,integer,integer)',
    'public.record_abuse_event(uuid,text,text,text,text,text,text,text,jsonb)',
    'public.record_orphan_play_purchase(text,text,text,text,integer,text,timestamp with time zone,timestamp with time zone,text,jsonb)',
    'public.renew_monthly_credits_for_all()',
    'public.replay_commit_checkpoint(uuid,uuid,integer,integer,numeric,integer,text,jsonb)',
    'public.resolve_user_price_country(uuid,text,text)',
    'public.rollup_admin_daily_stats(integer)',
    'public.sync_legacy_credit_balance(uuid)',
    'public.tools_claim_breadth(text,uuid)',
    'public.tools_commit_breadth(text,uuid,jsonb)'
  ] LOOP
    -- ::regprocedure raises if a signature is wrong, so nothing is skipped silently.
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', _sig::regprocedure);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', _sig::regprocedure);
  END LOOP;
END $$;

-- The app calls modify_sl_tp with a user id it supplies; require it to be the caller's own.
DO $$
DECLARE
  _def text := pg_get_functiondef('public.modify_sl_tp(uuid,uuid,numeric)'::regprocedure);
  _new text;
BEGIN
  IF _def LIKE '%auth.uid()%' THEN RETURN; END IF;
  _new := regexp_replace(_def, '\mBEGIN\M', E'BEGIN\n  IF auth.uid() IS DISTINCT FROM _user_id AND auth.role() IS DISTINCT FROM ''service_role'' THEN\n    RETURN jsonb_build_object(''error'', ''forbidden'');\n  END IF;\n');
  IF _new = _def THEN RAISE EXCEPTION 'modify_sl_tp: guard not inserted'; END IF;
  EXECUTE _new;
END $$;
REVOKE ALL ON FUNCTION public.modify_sl_tp(uuid,uuid,numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.modify_sl_tp(uuid,uuid,numeric) TO authenticated, service_role;

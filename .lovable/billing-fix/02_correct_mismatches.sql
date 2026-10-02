-- DRAFT (not applied). Run after 01_functions.sql. No purchase or credit history is deleted.
-- Case A: Google Play entitlement with NO store-confirmed purchase -> revoke premium,
--         leave the stored date untouched (no expiry is invented or extended).
-- Case B: store-confirmed, but our expiry is later than Google's -> cap at Google's expiry.
-- Every affected account is logged to admin_audit_logs before it is changed.
CREATE TEMP TABLE _bf AS
WITH g AS (
  SELECT user_id,
    MAX(expires_at) FILTER (WHERE verified_at IS NOT NULL AND expires_at IS NOT NULL
      AND purchase_state NOT IN ('pending_verification','credited_pending_verification','on_hold','expired','revoked','processing_error','credit_grant_failed')) AS store_end
  FROM public.google_play_purchases WHERE product_type = 'subs' GROUP BY user_id
)
SELECT e.user_id, e.plan, e.status, e.current_period_end AS internal_end, g.store_end,
       CASE WHEN g.store_end IS NULL THEN 'A_unverified' ELSE 'B_cap' END AS kind
FROM public.user_entitlements e LEFT JOIN g USING (user_id)
WHERE e.source = 'google_play' AND e.status IN ('active','grace','trial') AND e.current_period_end > now()
  AND (g.store_end IS NULL OR e.current_period_end > g.store_end + interval '1 hour');

INSERT INTO public.admin_audit_logs (action, target_type, target_id, metadata)
SELECT 'billing_fix_entitlement_correction', 'user', user_id::text,
       jsonb_build_object('kind', kind, 'plan_before', plan, 'status_before', status,
         'internal_expiry_before', internal_end, 'google_confirmed_expiry', store_end,
         'discrepancy_days', CASE WHEN store_end IS NULL THEN NULL
                                  ELSE round(extract(epoch FROM internal_end - store_end)/86400, 2) END)
FROM _bf;

-- Case B: cap to Google's expiry; access continues until then.
UPDATE public.user_entitlements e SET current_period_end = b.store_end, updated_at = now()
  FROM _bf b WHERE e.user_id = b.user_id AND b.kind = 'B_cap';
UPDATE public.user_subscriptions s SET billing_cycle_end = b.store_end, updated_at = now()
  FROM _bf b WHERE s.user_id = b.user_id AND b.kind = 'B_cap';

-- Case A: revoke premium. Stored dates are left as-is (not invented, not extended).
SELECT set_config('app.system_downgrade', 'on', true);
UPDATE public.user_entitlements e SET plan = 'starter', status = 'revoked', source = 'free', updated_at = now()
  FROM _bf b WHERE e.user_id = b.user_id AND b.kind = 'A_unverified';
UPDATE public.user_subscriptions s SET plan = 'starter', monthly_credits = 0, monthly_credits_used = 0,
       daily_credits = 0, daily_credits_used = 0, updated_at = now()
  FROM _bf b WHERE s.user_id = b.user_id AND b.kind = 'A_unverified';
UPDATE public.user_credit_balances c SET daily_credits = 0, monthly_credits = 0, updated_at = now()
  FROM _bf b WHERE c.user_id = b.user_id AND b.kind = 'A_unverified';
SELECT set_config('app.system_downgrade', 'off', true);
-- Unverified purchases stay 'credited_pending_verification' and are retried by the
-- reconcile job; if Google later confirms one, access and credits are granted then.

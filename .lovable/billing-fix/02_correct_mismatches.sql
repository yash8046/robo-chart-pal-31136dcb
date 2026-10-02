-- DRAFT (not applied). Run after 01. Records then corrects Google Play entitlements
-- whose stored expiry exceeds the latest store-confirmed expiry. No history is deleted.
WITH g AS (
  SELECT user_id, MAX(expires_at) FILTER (WHERE verified_at IS NOT NULL AND expires_at IS NOT NULL
    AND purchase_state NOT IN ('pending_verification','credited_pending_verification','on_hold','expired','revoked','processing_error','credit_grant_failed')) AS store_end
  FROM public.google_play_purchases WHERE product_type = 'subs' GROUP BY user_id
), m AS (
  SELECT e.user_id, e.current_period_end AS internal_end, g.store_end
  FROM public.user_entitlements e LEFT JOIN g USING (user_id)
  WHERE e.source = 'google_play' AND e.current_period_end > now()
    AND (g.store_end IS NULL OR e.current_period_end > g.store_end + interval '1 hour')
), logged AS (
  INSERT INTO public.admin_audit_logs (action, target_type, target_id, metadata)
  SELECT 'billing_fix_expiry_correction', 'user', user_id::text,
         jsonb_build_object('internal_expiry', internal_end, 'google_confirmed_expiry', store_end,
                            'discrepancy_days', round(extract(epoch FROM internal_end - COALESCE(store_end, now()))/86400, 2))
  FROM m RETURNING target_id
)
UPDATE public.user_entitlements e
   SET current_period_end = COALESCE(m.store_end, now()), updated_at = now()
  FROM m WHERE e.user_id = m.user_id;
-- Users whose corrected period is now in the past are downgraded by the existing
-- reconcile job / mark_google_play_entitlement_state on its next run.

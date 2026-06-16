
ALTER TABLE public.user_subscriptions DISABLE TRIGGER USER;

UPDATE public.google_play_purchases
SET expires_at = created_at + interval '365 days',
    updated_at = now(),
    raw_response = COALESCE(raw_response, '{}'::jsonb)
      || jsonb_build_object('expiry_corrected_at', now(), 'expiry_corrected_reason', 'yearly_fallback_fix')
WHERE product_id LIKE 'algo_%_yearly'
  AND product_type = 'subs'
  AND expires_at IS NOT NULL
  AND expires_at < created_at + interval '180 days';

UPDATE public.user_subscriptions us
SET billing_cycle_end = gpp.created_at + interval '365 days',
    updated_at = now()
FROM public.google_play_purchases gpp
WHERE gpp.user_id = us.user_id
  AND gpp.product_id LIKE 'algo_%_yearly'
  AND gpp.product_type = 'subs'
  AND us.billing_cycle_end IS NOT NULL
  AND us.billing_cycle_end < gpp.created_at + interval '180 days'
  AND gpp.created_at >= now() - interval '90 days';

UPDATE public.user_entitlements ue
SET current_period_end = gpp.created_at + interval '365 days',
    updated_at = now()
FROM public.google_play_purchases gpp
WHERE gpp.user_id = ue.user_id
  AND gpp.product_id LIKE 'algo_%_yearly'
  AND ue.current_period_end IS NOT NULL
  AND ue.current_period_end < gpp.created_at + interval '180 days'
  AND gpp.created_at >= now() - interval '90 days';

ALTER TABLE public.user_subscriptions ENABLE TRIGGER USER;

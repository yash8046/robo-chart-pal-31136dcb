
-- Backfill: fix subscriptions incorrectly marked as trial due to reliance on
-- the removed V1 field paidRecurringStartTime in V2 responses.
-- Correct any subs where recurringPrice.units > 0 (i.e., real paid subscription).
UPDATE public.purchases p
SET status = 'credits_granted',
    amount = COALESCE(
      NULLIF((p.raw_response->'lineItems'->0->'autoRenewingPlan'->'recurringPrice'->>'units'), '')::numeric,
      p.amount
    ),
    raw_response = jsonb_set(jsonb_set(p.raw_response, '{isTrial}', 'false'::jsonb, true), '{is_trial}', 'false'::jsonb, true)
WHERE p.type = 'subscription'
  AND p.status = 'active_trial'
  AND COALESCE((p.raw_response->'lineItems'->0->'autoRenewingPlan'->'recurringPrice'->>'units')::numeric, 0) > 0;

UPDATE public.google_play_purchases g
SET purchase_state = 'credits_granted',
    paid_amount = COALESCE(
      NULLIF((g.raw_provider_response->'lineItems'->0->'autoRenewingPlan'->'recurringPrice'->>'units'), '')::numeric,
      g.paid_amount
    )
WHERE g.product_type = 'subs'
  AND g.purchase_state = 'active_trial'
  AND COALESCE((g.raw_provider_response->'lineItems'->0->'autoRenewingPlan'->'recurringPrice'->>'units')::numeric, 0) > 0;

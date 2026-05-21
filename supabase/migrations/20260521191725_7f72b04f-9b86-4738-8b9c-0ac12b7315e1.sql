
UPDATE public.user_credit_balances b
SET daily_credits = 0,
    updated_at = now()
WHERE daily_credits > 0
  AND COALESCE((
    SELECT e.plan
    FROM public.user_entitlements e
    WHERE e.user_id = b.user_id AND e.status = 'active'
    ORDER BY e.updated_at DESC
    LIMIT 1
  ), 'starter') = 'starter';

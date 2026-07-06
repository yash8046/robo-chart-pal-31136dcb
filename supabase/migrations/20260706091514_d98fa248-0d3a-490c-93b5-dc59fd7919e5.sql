
-- Clear stale 10-minute timeouts on pending fallback limit orders so they can't
-- market-fill mid-session above the user's limit price.
UPDATE public.limit_orders
SET timeout_at = NULL
WHERE status IN ('pending','open','triggered')
  AND allow_market_fallback = true
  AND time_in_force = 'DAY'
  AND timeout_at IS NOT NULL;

-- Refund the incorrect Kotak fill for the affected user:
-- Order was placed at limit ₹350 but market-filled at ₹382.05 due to the
-- 10-minute timeout bug. Credit the ₹32.05 slippage back to their stock balance.
UPDATE public.portfolio_balance
SET balance = balance + 32.05,
    updated_at = now()
WHERE user_id = 'e4db4540-30c0-4e46-88f9-888e2749faf0'
  AND market = 'stock';

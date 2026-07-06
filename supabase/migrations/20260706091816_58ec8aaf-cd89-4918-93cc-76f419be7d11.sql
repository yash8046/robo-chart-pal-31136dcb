
-- For pending DAY orders with market fallback enabled, set timeout_at to
-- ~10 minutes before the order's session close (expires_at holds close time).
-- If already close to / past that window, leave it so the cron can fill now.
UPDATE public.limit_orders
SET timeout_at = expires_at - INTERVAL '10 minutes'
WHERE status IN ('pending','open','triggered')
  AND allow_market_fallback = true
  AND time_in_force = 'DAY'
  AND expires_at IS NOT NULL;

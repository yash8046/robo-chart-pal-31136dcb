
-- Add last_daily_claim column for anti-abuse daily credit claiming
ALTER TABLE public.user_subscriptions 
ADD COLUMN IF NOT EXISTS last_daily_claim date DEFAULT NULL;

-- Add purchased_credits column (never expire, separate from bonus)
ALTER TABLE public.user_subscriptions 
ADD COLUMN IF NOT EXISTS purchased_credits integer NOT NULL DEFAULT 0;

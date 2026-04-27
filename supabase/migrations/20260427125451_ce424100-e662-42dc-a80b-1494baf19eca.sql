ALTER TABLE public.user_subscriptions
ADD COLUMN IF NOT EXISTS daily_reward_streak integer NOT NULL DEFAULT 0;
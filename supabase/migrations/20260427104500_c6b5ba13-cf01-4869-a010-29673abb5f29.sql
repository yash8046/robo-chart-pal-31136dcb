ALTER TABLE public.user_subscriptions
DROP CONSTRAINT IF EXISTS user_subscriptions_plan_check;

ALTER TABLE public.user_subscriptions
ADD CONSTRAINT user_subscriptions_plan_check
CHECK (plan = ANY (ARRAY['starter'::text, 'starter_plus'::text, 'trader'::text, 'pro'::text]));
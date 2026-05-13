ALTER TABLE public.user_subscriptions
  ADD COLUMN IF NOT EXISTS razorpay_subscription_id text,
  ADD COLUMN IF NOT EXISTS razorpay_subscription_status text,
  ADD COLUMN IF NOT EXISTS razorpay_customer_id text,
  ADD COLUMN IF NOT EXISTS subscription_cancel_at_cycle_end boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_user_subscriptions_razorpay_sub
  ON public.user_subscriptions(razorpay_subscription_id)
  WHERE razorpay_subscription_id IS NOT NULL;
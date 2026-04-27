ALTER TABLE public.user_subscriptions DISABLE TRIGGER protect_subscription_fields;

WITH target_user AS (
  SELECT id AS user_id
  FROM public.profiles
  WHERE lower(email) = lower('yuvrajsingh99dgh@gmail.com')
)
INSERT INTO public.user_subscriptions (
  user_id,
  plan,
  monthly_credits,
  monthly_credits_used,
  daily_credits,
  daily_credits_used,
  daily_credits_reset_at,
  bonus_credits,
  updated_at
)
SELECT user_id, 'starter_plus', 20, 0, 5, 0, now(), 0, now()
FROM target_user
ON CONFLICT (user_id) DO UPDATE SET
  plan = 'starter_plus',
  monthly_credits = 20,
  monthly_credits_used = 0,
  daily_credits = 5,
  daily_credits_used = 0,
  daily_credits_reset_at = now(),
  updated_at = now();

ALTER TABLE public.user_subscriptions ENABLE TRIGGER protect_subscription_fields;

WITH target_user AS (
  SELECT id AS user_id
  FROM public.profiles
  WHERE lower(email) = lower('yuvrajsingh99dgh@gmail.com')
)
INSERT INTO public.user_entitlements (
  user_id,
  plan,
  status,
  source,
  product_id,
  current_period_start,
  current_period_end,
  updated_at
)
SELECT user_id, 'starter_plus', 'active', 'manual', 'algo_99', now(), now() + interval '1 month', now()
FROM target_user
ON CONFLICT (user_id) DO UPDATE SET
  plan = 'starter_plus',
  status = 'active',
  source = 'manual',
  product_id = 'algo_99',
  current_period_start = now(),
  current_period_end = now() + interval '1 month',
  updated_at = now();

WITH target_user AS (
  SELECT id AS user_id
  FROM public.profiles
  WHERE lower(email) = lower('yuvrajsingh99dgh@gmail.com')
)
INSERT INTO public.user_credit_balances (
  user_id,
  daily_credits,
  monthly_credits,
  topup_credits,
  bonus_credits,
  daily_credit_date,
  monthly_period_key,
  updated_at
)
SELECT user_id, 5, 20, 0, 0, (now() AT TIME ZONE 'Asia/Kolkata')::date, to_char(now(), 'YYYY-MM'), now()
FROM target_user
ON CONFLICT (user_id) DO UPDATE SET
  daily_credits = 5,
  monthly_credits = 20,
  daily_credit_date = (now() AT TIME ZONE 'Asia/Kolkata')::date,
  monthly_period_key = to_char(now(), 'YYYY-MM'),
  updated_at = now();

WITH target_user AS (
  SELECT id AS user_id
  FROM public.profiles
  WHERE lower(email) = lower('yuvrajsingh99dgh@gmail.com')
)
SELECT public.sync_legacy_credit_balance(user_id)
FROM target_user;
-- Bump Indian default starting balance to ₹1 crore (10,000,000 INR)

-- 1. Update the new-user trigger so future signups get ₹1Cr
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (NEW.id, NEW.email, COALESCE(NEW.raw_user_meta_data->>'full_name', ''));

  INSERT INTO public.portfolio_balance (market, balance, initial_balance, currency, user_id)
  VALUES ('stock', 10000000, 10000000, 'INR', NEW.id);

  INSERT INTO public.user_credits (user_id, credits) VALUES (NEW.id, 10);

  INSERT INTO public.user_subscriptions (user_id, plan, daily_credits, bonus_credits, bonus_credits_expiry)
  VALUES (NEW.id, 'starter', 0, 10, now() + interval '30 days');

  INSERT INTO public.user_levels (user_id, xp, level, tag)
  VALUES (NEW.id, 0, 1, 'Beginner');

  INSERT INTO public.notification_preferences (user_id) VALUES (NEW.id);

  RETURN NEW;
END;
$function$;

-- 2. Bump existing INR users who haven't actually traded yet (balance untouched at 10L)
UPDATE public.portfolio_balance
SET balance = 10000000,
    initial_balance = 10000000
WHERE currency = 'INR'
  AND initial_balance = 1000000
  AND balance = 1000000;
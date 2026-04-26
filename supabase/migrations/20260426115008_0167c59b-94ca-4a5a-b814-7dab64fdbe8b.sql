ALTER TABLE public.portfolio_balance
  ALTER COLUMN balance SET DEFAULT 1000000,
  ALTER COLUMN initial_balance SET DEFAULT 1000000;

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
  VALUES ('stock', 1000000, 1000000, 'INR', NEW.id);

  INSERT INTO public.user_credits (user_id, credits) VALUES (NEW.id, 10);

  INSERT INTO public.user_subscriptions (user_id, plan, daily_credits, bonus_credits, bonus_credits_expiry)
  VALUES (NEW.id, 'starter', 0, 10, now() + interval '30 days');

  INSERT INTO public.user_levels (user_id, xp, level, tag)
  VALUES (NEW.id, 0, 1, 'Beginner');

  INSERT INTO public.notification_preferences (user_id) VALUES (NEW.id);
  
  RETURN NEW;
END;
$function$;
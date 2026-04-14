
-- Create user_subscriptions table
CREATE TABLE public.user_subscriptions (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL UNIQUE,
  plan TEXT NOT NULL DEFAULT 'starter' CHECK (plan IN ('starter', 'trader', 'pro')),
  monthly_credits INTEGER NOT NULL DEFAULT 0,
  monthly_credits_used INTEGER NOT NULL DEFAULT 0,
  daily_credits INTEGER NOT NULL DEFAULT 5,
  daily_credits_used INTEGER NOT NULL DEFAULT 0,
  daily_credits_reset_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  bonus_credits INTEGER NOT NULL DEFAULT 20,
  bonus_credits_expiry TIMESTAMP WITH TIME ZONE DEFAULT (now() + interval '30 days'),
  daily_insight_count INTEGER NOT NULL DEFAULT 0,
  daily_backtest_count INTEGER NOT NULL DEFAULT 0,
  daily_us_insight_count INTEGER NOT NULL DEFAULT 0,
  billing_cycle_start TIMESTAMP WITH TIME ZONE DEFAULT now(),
  billing_cycle_end TIMESTAMP WITH TIME ZONE DEFAULT (now() + interval '30 days'),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.user_subscriptions ENABLE ROW LEVEL SECURITY;

-- RLS policies
CREATE POLICY "Users can view own subscription"
  ON public.user_subscriptions FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can update own subscription"
  ON public.user_subscriptions FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can insert own subscription"
  ON public.user_subscriptions FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

-- Update handle_new_user to also create a subscription row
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
  VALUES 
    ('stock', 1000000, 1000000, 'INR', NEW.id),
    ('crypto', 1000000, 1000000, 'INR', NEW.id);

  INSERT INTO public.user_credits (user_id, credits)
  VALUES (NEW.id, 10);

  INSERT INTO public.user_subscriptions (user_id, plan, daily_credits, bonus_credits, bonus_credits_expiry)
  VALUES (NEW.id, 'starter', 5, 20, now() + interval '30 days');
  
  RETURN NEW;
END;
$function$;

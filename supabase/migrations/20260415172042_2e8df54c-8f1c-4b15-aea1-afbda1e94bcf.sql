
-- User levels table
CREATE TABLE public.user_levels (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL UNIQUE,
  xp INTEGER NOT NULL DEFAULT 0,
  level INTEGER NOT NULL DEFAULT 1,
  tag TEXT NOT NULL DEFAULT 'Beginner',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.user_levels ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read own level" ON public.user_levels FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users update own level" ON public.user_levels FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users insert own level" ON public.user_levels FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

-- User achievements table
CREATE TABLE public.user_achievements (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  achievement_id TEXT NOT NULL,
  unlocked_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE(user_id, achievement_id)
);

ALTER TABLE public.user_achievements ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read own achievements" ON public.user_achievements FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users insert own achievements" ON public.user_achievements FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

-- Update handle_new_user trigger to create gamification rows
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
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
  VALUES (NEW.id, 'starter', 0, 10, now() + interval '30 days');

  INSERT INTO public.user_levels (user_id, xp, level, tag)
  VALUES (NEW.id, 0, 1, 'Beginner');
  
  RETURN NEW;
END;
$$;

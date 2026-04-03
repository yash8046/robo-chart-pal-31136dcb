
-- Create user_credits table
CREATE TABLE public.user_credits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE,
  credits integer NOT NULL DEFAULT 10,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.user_credits ENABLE ROW LEVEL SECURITY;

-- Users can read own credits
CREATE POLICY "Users read own credits" ON public.user_credits
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- Users can update own credits (edge function uses service role for actual deductions)
CREATE POLICY "Users update own credits" ON public.user_credits
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Users can insert own credits row
CREATE POLICY "Users insert own credits" ON public.user_credits
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

-- Update handle_new_user to also create credits row with 10 credits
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
  
  RETURN NEW;
END;
$function$;

-- Create credit_transactions log table for audit trail
CREATE TABLE public.credit_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  amount integer NOT NULL,
  action text NOT NULL,
  description text,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.credit_transactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read own transactions" ON public.credit_transactions
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- Only service role can insert transactions (via edge function)
CREATE POLICY "Deny client insert transactions" ON public.credit_transactions
  FOR INSERT TO authenticated
  WITH CHECK (false);

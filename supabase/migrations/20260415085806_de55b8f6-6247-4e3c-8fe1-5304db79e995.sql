
-- SIP Plans table
CREATE TABLE public.sip_plans (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  asset_type TEXT NOT NULL DEFAULT 'stock',
  symbol TEXT NOT NULL,
  sip_type TEXT NOT NULL DEFAULT 'fixed',
  monthly_budget NUMERIC NOT NULL DEFAULT 5000,
  risk_level TEXT NOT NULL DEFAULT 'medium',
  start_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status TEXT NOT NULL DEFAULT 'active',
  remaining_budget NUMERIC NOT NULL DEFAULT 0,
  strategy TEXT DEFAULT 'default',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.sip_plans ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read own sip_plans" ON public.sip_plans FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users insert own sip_plans" ON public.sip_plans FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own sip_plans" ON public.sip_plans FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete own sip_plans" ON public.sip_plans FOR DELETE USING (auth.uid() = user_id);

-- SIP Transactions table
CREATE TABLE public.sip_transactions (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  sip_id UUID NOT NULL REFERENCES public.sip_plans(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  symbol TEXT NOT NULL,
  price NUMERIC NOT NULL,
  quantity NUMERIC NOT NULL DEFAULT 0,
  total NUMERIC NOT NULL DEFAULT 0,
  action TEXT NOT NULL DEFAULT 'buy',
  reason TEXT,
  executed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.sip_transactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read own sip_transactions" ON public.sip_transactions FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users insert own sip_transactions" ON public.sip_transactions FOR INSERT WITH CHECK (auth.uid() = user_id);

-- SIP Holdings table
CREATE TABLE public.sip_holdings (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  symbol TEXT NOT NULL,
  asset_type TEXT NOT NULL DEFAULT 'stock',
  avg_price NUMERIC NOT NULL DEFAULT 0,
  total_qty NUMERIC NOT NULL DEFAULT 0,
  total_invested NUMERIC NOT NULL DEFAULT 0,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE(user_id, symbol)
);

ALTER TABLE public.sip_holdings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read own sip_holdings" ON public.sip_holdings FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users insert own sip_holdings" ON public.sip_holdings FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own sip_holdings" ON public.sip_holdings FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

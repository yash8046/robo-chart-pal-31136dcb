ALTER TABLE public.sip_holdings REPLICA IDENTITY FULL;
ALTER TABLE public.sip_transactions REPLICA IDENTITY FULL;
ALTER TABLE public.sip_plans REPLICA IDENTITY FULL;

ALTER PUBLICATION supabase_realtime ADD TABLE public.sip_holdings;
ALTER PUBLICATION supabase_realtime ADD TABLE public.sip_transactions;
ALTER PUBLICATION supabase_realtime ADD TABLE public.sip_plans;
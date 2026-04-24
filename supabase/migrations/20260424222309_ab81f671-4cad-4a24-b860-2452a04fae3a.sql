DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.paper_trades;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.paper_positions;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
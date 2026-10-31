CREATE TABLE public.fno_paper_accounts (
  user_id uuid PRIMARY KEY,
  initial_cash numeric NOT NULL CHECK (initial_cash > 0),
  state jsonb NOT NULL,
  version integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.fno_paper_accounts TO authenticated;
GRANT ALL ON public.fno_paper_accounts TO service_role;
ALTER TABLE public.fno_paper_accounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read own F&O practice account" ON public.fno_paper_accounts FOR SELECT TO authenticated USING (auth.uid() = user_id);
COMMENT ON TABLE public.fno_paper_accounts IS 'Isolated F&O practice (virtual money) ledger; written only by the fno-paper function with version checks.';
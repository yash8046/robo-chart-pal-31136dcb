ALTER TABLE public.paper_trades
  ADD COLUMN IF NOT EXISTS charges numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS charges_breakdown jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS net_amount numeric,
  ADD COLUMN IF NOT EXISTS realized_pnl numeric,
  ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'regular';

ALTER TABLE public.paper_positions
  ADD COLUMN IF NOT EXISTS total_buy_charges numeric NOT NULL DEFAULT 0;
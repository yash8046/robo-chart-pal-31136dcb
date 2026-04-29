ALTER TABLE public.google_play_purchases
ADD COLUMN IF NOT EXISTS paid_amount numeric;

ALTER TABLE public.purchases
ADD COLUMN IF NOT EXISTS paid_amount numeric;
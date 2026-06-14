-- BUG-04 / BUG-09: lock currency context onto each limit order
ALTER TABLE public.limit_orders
  ADD COLUMN IF NOT EXISTS price_currency text NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS fx_rate_at_placement numeric;

ALTER TABLE public.limit_orders
  ADD CONSTRAINT limit_orders_price_currency_check
  CHECK (price_currency IN ('INR','USD'));

-- BUG-05: persisted FX fallback for edge functions
CREATE TABLE IF NOT EXISTS public.system_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.system_settings TO authenticated;
GRANT ALL    ON public.system_settings TO service_role;

ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone authenticated can read system settings"
  ON public.system_settings FOR SELECT TO authenticated USING (true);

CREATE POLICY "Only admins can modify system settings"
  ON public.system_settings FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- Seed with the current hardcoded fallback so behaviour stays identical until
-- the first live refresh writes a fresh value.
INSERT INTO public.system_settings (key, value)
VALUES ('usd_inr_rate', jsonb_build_object('rate', 85.5, 'source', 'seed', 'updated_at', now()))
ON CONFLICT (key) DO NOTHING;

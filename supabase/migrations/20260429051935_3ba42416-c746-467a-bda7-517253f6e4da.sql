CREATE TABLE IF NOT EXISTS public.invalid_stock_fundamentals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  symbol text NOT NULL,
  yahoo_symbol text,
  stock_name text,
  missing_fields text[] NOT NULL DEFAULT '{}',
  attempted_symbols text[] NOT NULL DEFAULT '{}',
  retry_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'invalid',
  last_error text,
  detected_at timestamptz NOT NULL DEFAULT now(),
  last_checked_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT invalid_stock_fundamentals_symbol_unique UNIQUE (symbol),
  CONSTRAINT invalid_stock_fundamentals_status_check CHECK (status IN ('valid', 'invalid', 'fixed', 'error'))
);

ALTER TABLE public.invalid_stock_fundamentals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Backend manages invalid stock fundamentals"
ON public.invalid_stock_fundamentals
FOR ALL
USING (auth.role() = 'service_role')
WITH CHECK (auth.role() = 'service_role');

CREATE POLICY "Authenticated users can view invalid stock fundamentals"
ON public.invalid_stock_fundamentals
FOR SELECT
TO authenticated
USING (true);

CREATE INDEX IF NOT EXISTS idx_invalid_stock_fundamentals_status_checked
ON public.invalid_stock_fundamentals (status, last_checked_at DESC);

CREATE INDEX IF NOT EXISTS idx_invalid_stock_fundamentals_detected
ON public.invalid_stock_fundamentals (detected_at DESC);

CREATE OR REPLACE FUNCTION public.update_invalid_stock_fundamentals_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS update_invalid_stock_fundamentals_updated_at ON public.invalid_stock_fundamentals;
CREATE TRIGGER update_invalid_stock_fundamentals_updated_at
BEFORE UPDATE ON public.invalid_stock_fundamentals
FOR EACH ROW
EXECUTE FUNCTION public.update_invalid_stock_fundamentals_updated_at();
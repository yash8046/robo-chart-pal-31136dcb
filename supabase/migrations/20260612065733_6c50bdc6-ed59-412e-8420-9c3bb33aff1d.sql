CREATE TABLE IF NOT EXISTS public.stock_quotes_cache (
  cache_key TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS stock_quotes_cache_expires_at_idx ON public.stock_quotes_cache (expires_at);

GRANT ALL ON public.stock_quotes_cache TO service_role;

ALTER TABLE public.stock_quotes_cache ENABLE ROW LEVEL SECURITY;

CREATE POLICY "service_role_only_quotes_cache"
  ON public.stock_quotes_cache
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Cleanup function for expired entries (called periodically).
CREATE OR REPLACE FUNCTION public.cleanup_stock_quotes_cache()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.stock_quotes_cache WHERE expires_at < now() - interval '1 hour';
$$;
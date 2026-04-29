ALTER TABLE public.watchlist_stocks
ADD COLUMN IF NOT EXISTS company_domain text,
ADD COLUMN IF NOT EXISTS logo_path text,
ADD COLUMN IF NOT EXISTS logo_url text,
ADD COLUMN IF NOT EXISTS logo_source text,
ADD COLUMN IF NOT EXISTS logo_source_url text,
ADD COLUMN IF NOT EXISTS logo_checked_at timestamptz,
ADD COLUMN IF NOT EXISTS logo_status text NOT NULL DEFAULT 'pending';

CREATE TABLE IF NOT EXISTS public.stock_logo_domains (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  symbol text NOT NULL UNIQUE,
  company_name text,
  domain text NOT NULL,
  source text NOT NULL DEFAULT 'mapping',
  logo_source_url text,
  last_resolved_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.stock_logo_domains ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read stock logo domains" ON public.stock_logo_domains;
CREATE POLICY "Public read stock logo domains"
ON public.stock_logo_domains
FOR SELECT
USING (true);

DROP POLICY IF EXISTS "Backend manages stock logo domains" ON public.stock_logo_domains;
CREATE POLICY "Backend manages stock logo domains"
ON public.stock_logo_domains
FOR ALL
USING (auth.role() = 'service_role')
WITH CHECK (auth.role() = 'service_role');

CREATE TABLE IF NOT EXISTS public.stock_logo_fetch_logs (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  symbol text NOT NULL,
  company_name text,
  domain text,
  source_used text NOT NULL,
  status text NOT NULL,
  failure_reason text,
  attempt_count integer NOT NULL DEFAULT 0,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.stock_logo_fetch_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view stock logo fetch logs" ON public.stock_logo_fetch_logs;
CREATE POLICY "Authenticated users can view stock logo fetch logs"
ON public.stock_logo_fetch_logs
FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Backend manages stock logo fetch logs" ON public.stock_logo_fetch_logs;
CREATE POLICY "Backend manages stock logo fetch logs"
ON public.stock_logo_fetch_logs
FOR ALL
USING (auth.role() = 'service_role')
WITH CHECK (auth.role() = 'service_role');

CREATE INDEX IF NOT EXISTS idx_watchlist_stocks_logo_status
ON public.watchlist_stocks (logo_status, logo_checked_at);

CREATE INDEX IF NOT EXISTS idx_stock_logo_domains_domain
ON public.stock_logo_domains (domain);

CREATE INDEX IF NOT EXISTS idx_stock_logo_fetch_logs_symbol_created
ON public.stock_logo_fetch_logs (symbol, created_at DESC);

CREATE OR REPLACE FUNCTION public.update_stock_logo_domains_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS update_stock_logo_domains_updated_at ON public.stock_logo_domains;
CREATE TRIGGER update_stock_logo_domains_updated_at
BEFORE UPDATE ON public.stock_logo_domains
FOR EACH ROW
EXECUTE FUNCTION public.update_stock_logo_domains_updated_at();

INSERT INTO storage.buckets (id, name, public)
VALUES ('stock-logos', 'stock-logos', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "Public read stock logo files" ON storage.objects;
CREATE POLICY "Public read stock logo files"
ON storage.objects
FOR SELECT
USING (
  bucket_id = 'stock-logos'
  AND lower(storage.extension(name)) IN ('png', 'jpg', 'jpeg', 'webp', 'svg')
);

DROP POLICY IF EXISTS "Backend manages stock logo files" ON storage.objects;
CREATE POLICY "Backend manages stock logo files"
ON storage.objects
FOR ALL
USING (bucket_id = 'stock-logos' AND auth.role() = 'service_role')
WITH CHECK (bucket_id = 'stock-logos' AND auth.role() = 'service_role');
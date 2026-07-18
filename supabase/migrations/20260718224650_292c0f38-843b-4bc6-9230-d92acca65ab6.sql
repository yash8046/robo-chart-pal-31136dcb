
-- SEO pages registry for programmatic SEO
CREATE TABLE public.seo_pages (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,           -- full path e.g. "/stocks/aapl"
  kind TEXT NOT NULL,                  -- 'stock' | 'crypto' | 'etf' | 'index' | 'indicator' | 'strategy' | 'sector' | 'exchange' | 'market' | 'compare' | 'sub_analysis'
  symbol TEXT,                         -- ticker / slug key (e.g. 'AAPL', 'bitcoin')
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  priority NUMERIC NOT NULL DEFAULT 0.5,
  changefreq TEXT NOT NULL DEFAULT 'daily',
  indexable BOOLEAN NOT NULL DEFAULT true,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_generated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX seo_pages_kind_idx ON public.seo_pages(kind);
CREATE INDEX seo_pages_symbol_idx ON public.seo_pages(symbol);
CREATE INDEX seo_pages_indexable_idx ON public.seo_pages(indexable) WHERE indexable = true;

-- Public read (sitemap generation, indexable metadata), admin write only
GRANT SELECT ON public.seo_pages TO anon, authenticated;
GRANT ALL ON public.seo_pages TO service_role;

ALTER TABLE public.seo_pages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read indexable seo pages"
  ON public.seo_pages FOR SELECT
  USING (true);

CREATE POLICY "Admins can manage seo pages"
  ON public.seo_pages FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TRIGGER update_seo_pages_updated_at
  BEFORE UPDATE ON public.seo_pages
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

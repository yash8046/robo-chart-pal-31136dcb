-- lovable-cron-fallback-reviewed: external RSS news has no push/webhook; ingestion polls every 30 min (48/day), cleanup is hourly because expiry is enforced at query time
CREATE TABLE public.news_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  feed_url text NOT NULL UNIQUE,
  default_category text NOT NULL DEFAULT 'business',
  enabled boolean NOT NULL DEFAULT true,
  max_items_per_run int NOT NULL DEFAULT 15,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.news_sources TO service_role;
ALTER TABLE public.news_sources ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.news_config (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.news_config TO service_role;
ALTER TABLE public.news_config ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.news_stories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid REFERENCES public.news_sources(id) ON DELETE SET NULL,
  original_title text NOT NULL,
  original_excerpt text,
  title text,
  summary text,
  source_name text NOT NULL,
  source_url text NOT NULL,
  canonical_url text NOT NULL UNIQUE,
  image_url text,
  image_credit text,
  image_license text,
  category text NOT NULL DEFAULT 'business',
  freshness_class text NOT NULL DEFAULT 'routine',
  related_symbols text[] NOT NULL DEFAULT '{}',
  published_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  content_hash text NOT NULL UNIQUE,
  title_hash text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','published','failed','rejected')),
  attempts int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT news_published_complete CHECK (status <> 'published' OR (length(coalesce(title,'')) >= 10 AND length(coalesce(summary,'')) >= 120))
);
CREATE INDEX news_feed_idx ON public.news_stories (published_at DESC, id DESC) WHERE status = 'published';
CREATE INDEX news_category_idx ON public.news_stories (category, published_at DESC) WHERE status = 'published';
CREATE INDEX news_expires_idx ON public.news_stories (expires_at);
CREATE INDEX news_pending_idx ON public.news_stories (next_attempt_at) WHERE status = 'pending';
CREATE INDEX news_title_hash_idx ON public.news_stories (title_hash);

GRANT SELECT (id, title, summary, source_name, source_url, image_url, image_credit, category, related_symbols, published_at, expires_at, status) ON public.news_stories TO anon, authenticated;
GRANT ALL ON public.news_stories TO service_role;
ALTER TABLE public.news_stories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read published unexpired news" ON public.news_stories
  FOR SELECT TO anon, authenticated
  USING (status = 'published' AND expires_at > now());

CREATE OR REPLACE FUNCTION public.cleanup_expired_news()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  DELETE FROM public.news_stories
  WHERE expires_at <= now()
     OR (status IN ('failed','rejected') AND updated_at < now() - interval '3 days');
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE EXECUTE ON FUNCTION public.cleanup_expired_news() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_news() TO service_role;

INSERT INTO public.news_config (key, value) VALUES
 ('expiry_hours', '{"breaking":4,"routine":10,"earnings":36,"macro":48}'),
 ('ingest', '{"ai_batch":12,"max_attempts":3,"max_age_hours":24,"model":"google/gemini-3-flash-preview"}')
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.news_sources (name, feed_url, default_category) VALUES
 ('Economic Times', 'https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms', 'indian_markets'),
 ('Moneycontrol', 'https://www.moneycontrol.com/rss/marketreports.xml', 'indian_markets'),
 ('Livemint', 'https://www.livemint.com/rss/markets', 'indian_markets'),
 ('CNBC', 'https://www.cnbc.com/id/100003114/device/rss/rss.html', 'us_markets'),
 ('CoinDesk', 'https://www.coindesk.com/arc/outboundfeeds/rss/', 'crypto'),
 ('Cointelegraph', 'https://cointelegraph.com/rss', 'crypto')
ON CONFLICT (feed_url) DO NOTHING;

DO $$ BEGIN
  PERFORM cron.unschedule('news-cleanup') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname='news-cleanup');
  PERFORM cron.schedule('news-cleanup', '5 * * * *', 'select public.cleanup_expired_news()');
  PERFORM cron.unschedule('news-ingest') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname='news-ingest');
  PERFORM cron.schedule('news-ingest', '*/30 * * * *', $c$
    select net.http_post(
      url := 'https://wfqgedgfwyfnqporblww.supabase.co/functions/v1/news-ingest',
      headers := jsonb_build_object('Content-Type','application/json','x-cron-secret', public.get_cron_secret()),
      body := '{}'::jsonb, timeout_milliseconds := 120000)
  $c$);
END $$;
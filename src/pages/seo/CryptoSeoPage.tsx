// SEO landing for a single cryptocurrency. URL: /crypto-asset/:slug
// (the "-asset" suffix prevents collision with the existing HashRouter
// /crypto and /crypto/:pair routes used by the authenticated app).

import { Navigate, useParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { SeoLayout } from "./SeoLayout";
import { SeoHead } from "./SeoHead";
import {
  FaqBlock,
  InternalLinkGrid,
  SeoContentSections,
  StatGrid,
} from "./seoPrimitives";
import { resolveCryptoSlug } from "@/lib/seo/assetCatalog";
import { buildAssetContent } from "@/lib/seo/contentBuilder";
import {
  breadcrumbSchema,
  faqSchema,
  financialProductSchema,
  organizationSchema,
} from "@/lib/seo/schema";
import { canonicalUrl, ogImageUrl } from "@/lib/seo/seoConfig";
import { popularIndicators, popularStrategies, relatedCrypto } from "@/lib/seo/relatedLinks";

interface BinanceTicker24h {
  lastPrice: string;
  priceChangePercent: string;
  highPrice: string;
  lowPrice: string;
  quoteVolume: string;
}

async function fetchBinanceTicker(pair: string): Promise<BinanceTicker24h | null> {
  try {
    const r = await fetch(`https://api.binance.com/api/v3/ticker/24hr?symbol=${pair}`);
    if (!r.ok) return null;
    return (await r.json()) as BinanceTicker24h;
  } catch {
    return null;
  }
}

export default function CryptoSeoPage() {
  const { slug = "" } = useParams();
  const meta = resolveCryptoSlug(slug);
  const [ticker, setTicker] = useState<BinanceTicker24h | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!meta) return;
    let cancel = false;
    fetchBinanceTicker(meta.pair).then((t) => {
      if (!cancel) {
        setTicker(t);
        setLoaded(true);
      }
    });
    return () => {
      cancel = true;
    };
  }, [meta?.pair]);

  if (!meta) return <Navigate to="/market/crypto" replace />;

  const price = ticker ? Number(ticker.lastPrice) : undefined;
  const changePct = ticker ? Number(ticker.priceChangePercent) : undefined;
  const dayHigh = ticker ? Number(ticker.highPrice) : undefined;
  const dayLow = ticker ? Number(ticker.lowPrice) : undefined;
  const volume = ticker ? Number(ticker.quoteVolume) : undefined;

  const overview = {
    name: meta.name,
    symbol: meta.symbol,
    kind: "crypto" as const,
    region: "global" as const,
    exchange: "global crypto spot markets",
    currency: "USD",
    price,
    changePct,
    dayHigh,
    dayLow,
    volume,
  };
  const content = buildAssetContent(overview);
  const pathname = `/crypto-asset/${slug.toLowerCase()}`;
  const url = canonicalUrl(pathname);
  const noindex = loaded && !ticker;

  const priceStr = price !== undefined ? `$${price.toLocaleString(undefined, { maximumFractionDigits: price < 1 ? 6 : 2 })}` : "—";
  const changeStr = changePct !== undefined ? `${changePct >= 0 ? "+" : ""}${changePct.toFixed(2)}%` : "—";

  const breadcrumbs = [
    { name: "Home", url: canonicalUrl("/") },
    { name: "Crypto", url: canonicalUrl("/market/crypto") },
    { name: `${meta.name} (${meta.symbol})`, url },
  ];

  const schemas = [
    organizationSchema(),
    breadcrumbSchema(breadcrumbs),
    faqSchema(content.faqs),
    financialProductSchema({
      name: meta.name,
      ticker: meta.symbol,
      description: content.metaDescription,
      url,
      exchange: "global crypto spot markets",
      currency: "USD",
      price,
    }),
  ];

  const stats = [
    { label: "Price", value: priceStr },
    { label: "24h change", value: changeStr },
    { label: "24h range", value: dayLow !== undefined && dayHigh !== undefined ? `${dayLow} – ${dayHigh}` : "—" },
    { label: "24h volume", value: volume ? `$${(volume / 1e6).toFixed(1)}M` : "—" },
  ];

  return (
    <SeoLayout breadcrumbs={breadcrumbs} ctaHref={`/#/crypto/${meta.pair}`} ctaLabel="Open in app">
      <SeoHead
        title={content.seoTitle}
        description={content.metaDescription}
        pathname={pathname}
        noindex={noindex}
        schemas={schemas}
        image={ogImageUrl({ kind: "crypto", symbol: meta.pair })}
      />
      <h1 className="text-3xl md:text-4xl font-bold tracking-tight">{content.h1}</h1>
      <p className="mt-3 text-muted-foreground max-w-3xl">{content.intro}</p>
      <StatGrid items={stats} />

      <div className="mt-6 flex flex-wrap gap-2">
        <a href={`/#/crypto/${meta.pair}`} className="inline-flex items-center rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90">Live chart & AI Insight →</a>
        <a href={`/#/crypto/${meta.pair}`} className="inline-flex items-center rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted/50">Paper-trade {meta.symbol}</a>
      </div>

      <SeoContentSections sections={content.sections} />
      <InternalLinkGrid heading="Other cryptocurrencies" items={relatedCrypto(meta.slug)} />
      <InternalLinkGrid heading="Popular indicators" items={popularIndicators()} />
      <InternalLinkGrid heading="Popular strategies" items={popularStrategies()} />
      <FaqBlock items={content.faqs} />
    </SeoLayout>
  );
}

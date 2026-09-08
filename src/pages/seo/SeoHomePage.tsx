// Public "Learn" hub — root for educational pages. Also serves /
// for web visitors that hit the SEO surface with no specific route.

import { SeoLayout } from "./SeoLayout";
import { SeoHead } from "./SeoHead";
import { InternalLinkGrid, SeoSection } from "./seoPrimitives";
import {
  CRYPTO_ASSETS,
  ETF_ASSETS,
  EXCHANGES,
  INDEX_ASSETS,
  INDIA_TOP_STOCKS,
  INDICATORS,
  SECTORS,
  STRATEGIES,
  topUsStocks,
} from "@/lib/seo/assetCatalog";
import { organizationSchema, websiteSchema, breadcrumbSchema } from "@/lib/seo/schema";
import { canonicalUrl } from "@/lib/seo/seoConfig";
import BrandWordmark from "@/components/BrandWordmark";

interface HomeOpts {
  variant: "home" | "learn";
}

export default function SeoHomePage({ variant }: HomeOpts) {
  const isLearn = variant === "learn";
  const pathname = isLearn ? "/learn" : "/";
  const url = canonicalUrl(pathname);
  const title = isLearn
    ? "Learn Technical Analysis, Indicators & Strategies — AlgoInsight"
    : "AlgoInsight — Live Stock, ETF & Crypto Prices, Charts and AI Insights";
  const description = isLearn
    ? "Free, non-advisory guides to technical indicators, strategies and paper trading. Learn RSI, MACD, moving averages, breakouts and more with AlgoInsight."
    : "AlgoInsight tracks live prices, interactive charts, technicals and non-advisory AI insights across US stocks, Indian NSE / BSE stocks, ETFs, indices and cryptocurrencies. Paper-trade risk-free.";
  const breadcrumbs = isLearn
    ? [{ name: "Home", url: canonicalUrl("/") }, { name: "Learn", url }]
    : [{ name: "Home", url }];
  const schemas = [organizationSchema(), websiteSchema(), breadcrumbSchema(breadcrumbs)];

  return (
    <SeoLayout breadcrumbs={isLearn ? breadcrumbs : []}>
      <SeoHead title={title} description={description} pathname={pathname} schemas={schemas} />
      <h1 className="text-3xl md:text-4xl font-bold tracking-tight">
        {isLearn ? "Learn technical analysis" : <><BrandWordmark /> <span>— research every market</span></>}
      </h1>
      <p className="mt-3 text-muted-foreground max-w-3xl">{description}</p>

      {!isLearn && (
        <>
          <InternalLinkGrid heading="Top US stocks" items={topUsStocks(12).map((s) => ({ href: `/stocks/${s.symbol.toLowerCase()}`, label: s.name, sub: s.symbol }))} />
          <InternalLinkGrid heading="NIFTY & SENSEX heavyweights" items={INDIA_TOP_STOCKS.slice(0, 12).map((s) => ({ href: `/stocks/${s.ticker}`, label: s.name, sub: s.symbol.replace(".NS", "") }))} />
          <InternalLinkGrid heading="Top cryptocurrencies" items={CRYPTO_ASSETS.slice(0, 12).map((c) => ({ href: `/crypto-asset/${c.slug}`, label: c.name, sub: c.symbol }))} />
          <InternalLinkGrid heading="Major indices" items={INDEX_ASSETS.map((i) => ({ href: `/indices/${i.slug}`, label: i.name, sub: i.symbol }))} />
          <InternalLinkGrid heading="Popular ETFs" items={ETF_ASSETS.slice(0, 8).map((e) => ({ href: `/etf/${e.ticker}`, label: e.name, sub: e.symbol }))} />
        </>
      )}

      <InternalLinkGrid heading="Technical indicators" items={INDICATORS.map((i) => ({ href: `/indicator/${i.slug}`, label: i.name }))} />
      <InternalLinkGrid heading="Strategies" items={STRATEGIES.map((s) => ({ href: `/strategy/${s.slug}`, label: s.name }))} />
      <InternalLinkGrid heading="Sectors" items={SECTORS.map((s) => ({ href: `/sector/${s.slug}`, label: s.name }))} />
      <InternalLinkGrid heading="Exchanges" items={EXCHANGES.map((e) => ({ href: `/exchange/${e.slug}`, label: e.name }))} />

      <SeoSection heading="About AlgoInsight">
        <p>AlgoInsight is an AI-powered market research and paper-trading platform for US stocks, Indian NSE / BSE stocks, ETFs, indices and cryptocurrencies. Practise trades with virtual capital, study live interactive charts with 60+ drawing tools, and read observational AI Insights on any ticker. AlgoInsight is not a SEBI-registered investment advisor or SEC-registered broker-dealer — nothing on this site is investment advice.</p>
      </SeoSection>
    </SeoLayout>
  );
}

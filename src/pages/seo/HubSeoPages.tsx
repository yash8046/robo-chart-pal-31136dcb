// Market, sector, exchange and comparison landing pages. These are hub
// pages — they aggregate many internal links and content, giving Google
// clear category structure for the site.

import { Navigate, useParams } from "react-router-dom";
import { SeoLayout } from "./SeoLayout";
import { SeoHead } from "./SeoHead";
import { FaqBlock, InternalLinkGrid, SeoSection } from "./seoPrimitives";
import { US_STOCK_UNIVERSE } from "@/data/usStockUniverse";
import {
  CRYPTO_ASSETS,
  ETF_ASSETS,
  EXCHANGES,
  INDEX_ASSETS,
  INDIA_TOP_STOCKS,
  SECTORS,
  resolveStockTicker,
} from "@/lib/seo/assetCatalog";
import { articleSchema, breadcrumbSchema, faqSchema, organizationSchema, type FaqItem } from "@/lib/seo/schema";
import { canonicalUrl } from "@/lib/seo/seoConfig";

// ---------------- Market ----------------
export function MarketSeoPage() {
  const { region = "" } = useParams();
  const r = region.toLowerCase();
  if (!["us", "india", "crypto"].includes(r)) return <Navigate to="/" replace />;
  const isCrypto = r === "crypto";
  const isIndia = r === "india";
  const title = isCrypto
    ? "Cryptocurrency Prices, Charts & AI Insights — AlgoInsight"
    : isIndia
    ? "Indian Stock Market (NSE / BSE) — Live Prices, Charts & AI Insights"
    : "US Stock Market — Live Prices, Charts & AI Insights";
  const description = isCrypto
    ? "Live prices, interactive charts and non-advisory AI insights for the top cryptocurrencies. Paper-trade risk-free with AlgoInsight."
    : isIndia
    ? "Live NSE / BSE prices, interactive charts, technicals and non-advisory AI insights for Indian stocks. Practise trading risk-free in AlgoInsight."
    : "Live NASDAQ and NYSE prices, interactive charts, technicals and non-advisory AI insights for US stocks. Practise trading risk-free in AlgoInsight.";
  const pathname = `/market/${r}`;
  const url = canonicalUrl(pathname);
  const items = isCrypto
    ? CRYPTO_ASSETS.slice(0, 30).map((c) => ({ href: `/crypto-asset/${c.slug}`, label: c.name, sub: c.symbol }))
    : isIndia
    ? INDIA_TOP_STOCKS.map((s) => ({ href: `/stocks/${s.ticker}`, label: s.name, sub: s.symbol.replace(".NS", "") }))
    : US_STOCK_UNIVERSE.slice(0, 60).map((s) => ({ href: `/stocks/${s.symbol.toLowerCase()}`, label: s.name, sub: s.symbol }));

  const faqs: FaqItem[] = [
    { q: isCrypto ? "How does AlgoInsight track crypto prices?" : "How does AlgoInsight source these prices?", a: isCrypto ? "Prices stream from Binance in real time via a WebSocket connection." : "Prices are sourced from Yahoo Finance and other primary providers, typically refreshing within a few seconds during market hours." },
    { q: "Can I trade real money on AlgoInsight?", a: "No. AlgoInsight is a research and paper-trading platform. Every user starts with virtual capital and can practise long or short positions risk-free." },
    { q: "Does AlgoInsight give buy or sell recommendations?", a: "No. All AI Insights are observational — framed as BULLISH / BEARISH / NEUTRAL BIAS. AlgoInsight is not a SEBI-registered investment advisor or SEC-registered broker-dealer." },
  ];
  const breadcrumbs = [{ name: "Home", url: canonicalUrl("/") }, { name: isCrypto ? "Crypto" : isIndia ? "Indian market" : "US market", url }];
  const schemas = [organizationSchema(), breadcrumbSchema(breadcrumbs), faqSchema(faqs), articleSchema({ headline: title, description, url })];
  return (
    <SeoLayout breadcrumbs={breadcrumbs}>
      <SeoHead title={title} description={description} pathname={pathname} schemas={schemas} />
      <h1 className="text-3xl md:text-4xl font-bold tracking-tight">{title.split(" — ")[0]}</h1>
      <p className="mt-3 text-muted-foreground max-w-3xl">{description}</p>
      <InternalLinkGrid heading={isCrypto ? "Top cryptocurrencies" : isIndia ? "NIFTY & SENSEX heavyweights" : "Top US stocks"} items={items} />
      {!isCrypto && (
        <InternalLinkGrid heading={isIndia ? "Indian indices" : "US indices"} items={INDEX_ASSETS.filter((i) => (isIndia ? i.region === "india" : i.region === "us")).map((i) => ({ href: `/indices/${i.slug}`, label: i.name, sub: i.symbol }))} />
      )}
      {!isCrypto && !isIndia && (
        <InternalLinkGrid heading="Popular ETFs" items={ETF_ASSETS.slice(0, 8).map((e) => ({ href: `/etf/${e.ticker}`, label: e.name, sub: e.symbol }))} />
      )}
      <FaqBlock items={faqs} />
    </SeoLayout>
  );
}

// ---------------- Sector ----------------
export function SectorSeoPage() {
  const { slug = "" } = useParams();
  const sector = SECTORS.find((s) => s.slug === slug.toLowerCase());
  if (!sector) return <Navigate to="/" replace />;
  const usStocks = US_STOCK_UNIVERSE.filter((s) => s.sector.toLowerCase() === sector.name.toLowerCase());
  const inStocks = INDIA_TOP_STOCKS.filter((s) => s.sector.toLowerCase() === sector.name.toLowerCase());
  const items = [
    ...usStocks.slice(0, 20).map((s) => ({ href: `/stocks/${s.symbol.toLowerCase()}`, label: s.name, sub: s.symbol })),
    ...inStocks.map((s) => ({ href: `/stocks/${s.ticker}`, label: s.name, sub: s.symbol.replace(".NS", "") })),
  ];
  const pathname = `/sector/${sector.slug}`;
  const url = canonicalUrl(pathname);
  const title = `${sector.name} Sector Stocks — Live Prices, Charts & AI Insights | AlgoInsight`;
  const description = `Track ${sector.name} sector stocks across US and Indian markets. Live prices, technicals and non-advisory AI insights on AlgoInsight.`;
  const breadcrumbs = [{ name: "Home", url: canonicalUrl("/") }, { name: `${sector.name} sector`, url }];
  const schemas = [organizationSchema(), breadcrumbSchema(breadcrumbs), articleSchema({ headline: title, description, url })];
  return (
    <SeoLayout breadcrumbs={breadcrumbs}>
      <SeoHead title={title} description={description} pathname={pathname} schemas={schemas} noindex={items.length === 0} />
      <h1 className="text-3xl md:text-4xl font-bold tracking-tight">{sector.name} sector</h1>
      <p className="mt-3 text-muted-foreground max-w-3xl">{description}</p>
      <SeoSection heading={`About the ${sector.name} sector`}>
        <p>The {sector.name} sector groups companies with similar business models and end-market exposure. Sector rotation — capital flowing between sectors as macro conditions shift — is one of the most-watched patterns in market analysis.</p>
      </SeoSection>
      <InternalLinkGrid heading={`${sector.name} stocks`} items={items} />
      <InternalLinkGrid heading="Other sectors" items={SECTORS.filter((s) => s.slug !== sector.slug).slice(0, 6).map((s) => ({ href: `/sector/${s.slug}`, label: s.name }))} />
    </SeoLayout>
  );
}

// ---------------- Exchange ----------------
export function ExchangeSeoPage() {
  const { slug = "" } = useParams();
  const ex = EXCHANGES.find((e) => e.slug === slug.toLowerCase());
  if (!ex) return <Navigate to="/" replace />;
  const stocks = ex.region === "us"
    ? US_STOCK_UNIVERSE.slice(0, 40).map((s) => ({ href: `/stocks/${s.symbol.toLowerCase()}`, label: s.name, sub: s.symbol }))
    : INDIA_TOP_STOCKS.map((s) => ({ href: `/stocks/${s.ticker}`, label: s.name, sub: s.symbol.replace(".NS", "") }));
  const pathname = `/exchange/${ex.slug}`;
  const url = canonicalUrl(pathname);
  const title = `${ex.name} — Live Prices, Charts & AI Insights | AlgoInsight`;
  const description = `Track ${ex.name} listed companies. Live prices, technicals and non-advisory AI insights on AlgoInsight.`;
  const breadcrumbs = [{ name: "Home", url: canonicalUrl("/") }, { name: ex.name, url }];
  const schemas = [organizationSchema(), breadcrumbSchema(breadcrumbs), articleSchema({ headline: title, description, url })];
  return (
    <SeoLayout breadcrumbs={breadcrumbs}>
      <SeoHead title={title} description={description} pathname={pathname} schemas={schemas} />
      <h1 className="text-3xl md:text-4xl font-bold tracking-tight">{ex.name}</h1>
      <p className="mt-3 text-muted-foreground max-w-3xl">{description}</p>
      <SeoSection heading={`Trading hours & context`}>
        <p>{ex.region === "us" ? `${ex.name} operates during US market hours (09:30–16:00 ET, Monday–Friday, excluding US holidays).` : `${ex.name} operates during Indian market hours (09:15–15:30 IST, Monday–Friday, excluding Indian holidays).`} AlgoInsight tracks {ex.name}-listed companies in real time and offers a paper-trading simulator so you can practise without risking real capital.</p>
      </SeoSection>
      <InternalLinkGrid heading={`Companies on ${ex.name}`} items={stocks} />
      <InternalLinkGrid heading="Other exchanges" items={EXCHANGES.filter((e) => e.slug !== ex.slug).map((e) => ({ href: `/exchange/${e.slug}`, label: e.name }))} />
    </SeoLayout>
  );
}

// ---------------- Compare ----------------
export function CompareSeoPage() {
  const { pair = "" } = useParams();
  const parts = pair.toLowerCase().split("-vs-");
  if (parts.length !== 2) return <Navigate to="/" replace />;
  const [a, b] = parts;
  const aMeta = resolveStockTicker(a);
  const bMeta = resolveStockTicker(b);
  const aCoin = CRYPTO_ASSETS.find((c) => c.slug === a);
  const bCoin = CRYPTO_ASSETS.find((c) => c.slug === b);
  const aName = aMeta?.name ?? aCoin?.name ?? a.toUpperCase();
  const bName = bMeta?.name ?? bCoin?.name ?? b.toUpperCase();
  const aSym = aMeta?.symbol.replace(".NS", "") ?? aCoin?.symbol ?? a.toUpperCase();
  const bSym = bMeta?.symbol.replace(".NS", "") ?? bCoin?.symbol ?? b.toUpperCase();
  if (!(aMeta || aCoin) || !(bMeta || bCoin)) return <Navigate to="/" replace />;

  const pathname = `/compare/${a}-vs-${b}`;
  const url = canonicalUrl(pathname);
  const title = `${aSym} vs ${bSym} — Side-by-side Comparison | AlgoInsight`;
  const description = `Compare ${aName} (${aSym}) vs ${bName} (${bSym}). Live prices, technicals and non-advisory AI insights side by side on AlgoInsight.`;
  const breadcrumbs = [{ name: "Home", url: canonicalUrl("/") }, { name: `${aSym} vs ${bSym}`, url }];
  const faqs: FaqItem[] = [
    { q: `Should I buy ${aSym} or ${bSym}?`, a: `AlgoInsight does not make buy or sell recommendations. This page shows an observational comparison of live prices and technical context for both — the decision remains yours.` },
    { q: `How are these prices sourced?`, a: `Stock prices come from Yahoo Finance; crypto prices from Binance. Both refresh in near real time on the individual asset pages linked below.` },
    { q: `Can I paper-trade both on AlgoInsight?`, a: `Yes. Every AlgoInsight user starts with virtual capital and can practise trades on ${aSym}, ${bSym}, and thousands of other tickers risk-free.` },
  ];
  const schemas = [organizationSchema(), breadcrumbSchema(breadcrumbs), faqSchema(faqs), articleSchema({ headline: title, description, url })];

  return (
    <SeoLayout breadcrumbs={breadcrumbs}>
      <SeoHead title={title} description={description} pathname={pathname} schemas={schemas} />
      <h1 className="text-3xl md:text-4xl font-bold tracking-tight">{aName} vs {bName}</h1>
      <p className="mt-3 text-muted-foreground max-w-3xl">{description}</p>
      <SeoSection heading={`Side-by-side snapshot`}>
        <p>{aName} ({aSym}) and {bName} ({bSym}) are two closely-watched {aCoin && bCoin ? "cryptocurrencies" : aMeta && bMeta ? `${aMeta.sector.toLowerCase()} stocks` : "assets"}. Open both individual pages to see their live prices, charts, technicals and non-advisory AI Insights.</p>
      </SeoSection>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
        <a href={aCoin ? `/crypto-asset/${a}` : `/stocks/${a}`} className="rounded-md border border-border/60 p-4 hover:bg-muted/40">
          <div className="text-lg font-semibold">{aName}</div>
          <div className="text-sm text-muted-foreground">{aSym} — view live page →</div>
        </a>
        <a href={bCoin ? `/crypto-asset/${b}` : `/stocks/${b}`} className="rounded-md border border-border/60 p-4 hover:bg-muted/40">
          <div className="text-lg font-semibold">{bName}</div>
          <div className="text-sm text-muted-foreground">{bSym} — view live page →</div>
        </a>
      </div>
      <FaqBlock items={faqs} />
    </SeoLayout>
  );
}

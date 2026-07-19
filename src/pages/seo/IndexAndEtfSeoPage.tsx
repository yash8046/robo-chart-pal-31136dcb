// SEO landing for indices (S&P 500, NIFTY 50, etc.) and ETFs. Two files
// share the same shell but differ in canonical/URL structure.

import { Navigate, useParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { SeoLayout } from "./SeoLayout";
import { SeoHead } from "./SeoHead";
import { FaqBlock, InternalLinkGrid, SeoContentSections, StatGrid } from "./seoPrimitives";
import { ETF_ASSETS, INDEX_ASSETS } from "@/lib/seo/assetCatalog";
import { fetchSeoQuote, type SeoQuote } from "@/lib/seo/fetchSeoQuote";
import { buildAssetContent } from "@/lib/seo/contentBuilder";
import { breadcrumbSchema, faqSchema, financialProductSchema, organizationSchema } from "@/lib/seo/schema";
import { canonicalUrl, ogImageUrl } from "@/lib/seo/seoConfig";
import { popularIndicators, popularStrategies } from "@/lib/seo/relatedLinks";

function useQuote(sym: string | undefined) {
  const [q, setQ] = useState<SeoQuote | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!sym) return;
    let cancel = false;
    fetchSeoQuote(sym).then((r) => {
      if (!cancel) { setQ(r); setLoaded(true); }
    });
    return () => { cancel = true; };
  }, [sym]);
  return { q, loaded };
}

export function IndexSeoPage() {
  const { slug = "" } = useParams();
  const meta = INDEX_ASSETS.find((i) => i.slug === slug.toLowerCase());
  const { q, loaded } = useQuote(meta?.symbol);
  if (!meta) return <Navigate to="/" replace />;
  return renderAssetPage({
    kind: "index",
    name: meta.name,
    symbol: meta.symbol,
    displaySymbol: meta.symbol,
    region: meta.region,
    exchange: meta.region === "india" ? "NSE / BSE" : "US indices",
    slug: meta.slug,
    pathname: `/indices/${meta.slug}`,
    ctaHref: "/#/",
    breadcrumbLabel: "Indices",
    breadcrumbHref: "/#/",
    quote: q,
    loaded,
    otherLinks: INDEX_ASSETS.filter((i) => i.slug !== meta.slug).slice(0, 6).map((i) => ({
      href: `/indices/${i.slug}`,
      label: i.name,
      sub: i.symbol,
    })),
    otherHeading: "Other indices",
  });
}

export function EtfSeoPage() {
  const { ticker = "" } = useParams();
  const meta = ETF_ASSETS.find((e) => e.ticker === ticker.toLowerCase());
  const { q, loaded } = useQuote(meta?.symbol);
  if (!meta) return <Navigate to="/" replace />;
  return renderAssetPage({
    kind: "etf",
    name: meta.name,
    symbol: meta.symbol,
    displaySymbol: meta.symbol,
    region: "us",
    exchange: "NYSE Arca / NASDAQ",
    slug: meta.ticker,
    pathname: `/etf/${meta.ticker}`,
    ctaHref: `/#/stock/${meta.symbol}`,
    breadcrumbLabel: "ETFs",
    breadcrumbHref: "/",
    quote: q,
    loaded,
    otherLinks: ETF_ASSETS.filter((e) => e.ticker !== meta.ticker).slice(0, 6).map((e) => ({
      href: `/etf/${e.ticker}`,
      label: e.name,
      sub: e.symbol,
    })),
    otherHeading: "Other ETFs",
  });
}

function renderAssetPage(p: {
  kind: "index" | "etf";
  name: string;
  symbol: string;
  displaySymbol: string;
  region: "us" | "india" | "global";
  exchange: string;
  slug: string;
  pathname: string;
  ctaHref: string;
  breadcrumbLabel: string;
  breadcrumbHref: string;
  quote: SeoQuote | null;
  loaded: boolean;
  otherLinks: { href: string; label: string; sub?: string }[];
  otherHeading: string;
}) {
  const currency = p.region === "india" ? "INR" : "USD";
  const overview = {
    name: p.name,
    symbol: p.displaySymbol,
    kind: p.kind,
    region: p.region,
    exchange: p.exchange,
    currency,
    price: p.quote?.price,
    changePct: p.quote?.changePct,
    dayHigh: p.quote?.dayHigh,
    dayLow: p.quote?.dayLow,
    weekHigh52: p.quote?.weekHigh52,
    weekLow52: p.quote?.weekLow52,
    volume: p.quote?.volume,
  };
  const content = buildAssetContent(overview);
  const url = canonicalUrl(p.pathname);
  const priceStr = p.quote?.price !== undefined
    ? new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(p.quote.price)
    : "—";
  const changeStr = p.quote?.changePct !== undefined ? `${p.quote.changePct >= 0 ? "+" : ""}${p.quote.changePct.toFixed(2)}%` : "—";
  const noindex = p.loaded && !p.quote;

  const breadcrumbs = [
    { name: "Home", url: canonicalUrl("/") },
    { name: p.breadcrumbLabel, url: p.breadcrumbHref.startsWith("http") ? p.breadcrumbHref : canonicalUrl(p.breadcrumbHref) },
    { name: p.name, url },
  ];
  const schemas = [
    organizationSchema(),
    breadcrumbSchema(breadcrumbs),
    faqSchema(content.faqs),
    financialProductSchema({
      name: p.name,
      ticker: p.displaySymbol,
      description: content.metaDescription,
      url,
      exchange: p.exchange,
      currency,
      price: p.quote?.price,
    }),
  ];
  const stats = [
    { label: "Value", value: priceStr },
    { label: "Change", value: changeStr },
    { label: "Range", value: p.quote?.dayLow !== undefined && p.quote?.dayHigh !== undefined ? `${p.quote.dayLow.toFixed(2)} – ${p.quote.dayHigh.toFixed(2)}` : "—" },
    { label: "Exchange", value: p.exchange },
  ];
  return (
    <SeoLayout breadcrumbs={breadcrumbs} ctaHref={p.ctaHref} ctaLabel="Open in app">
      <SeoHead title={content.seoTitle} description={content.metaDescription} pathname={p.pathname} noindex={noindex} schemas={schemas} image={ogImageUrl({ kind: p.kind, symbol: p.symbol, title: p.displaySymbol, subtitle: p.name })} />
      <h1 className="text-3xl md:text-4xl font-bold tracking-tight">{content.h1}</h1>
      <p className="mt-3 text-muted-foreground max-w-3xl">{content.intro}</p>
      <StatGrid items={stats} />
      <SeoContentSections sections={content.sections} />
      <InternalLinkGrid heading={p.otherHeading} items={p.otherLinks} />
      <InternalLinkGrid heading="Popular indicators" items={popularIndicators()} />
      <InternalLinkGrid heading="Popular strategies" items={popularStrategies()} />
      <FaqBlock items={content.faqs} />
    </SeoLayout>
  );
}

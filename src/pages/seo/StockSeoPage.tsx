// Public SEO landing page for a single stock ticker. URL: /stocks/:ticker
// Renders long-form content assembled from live market data, technicals,
// FAQs, and internal links. Never a "thin" page — content is gated behind
// wordCount and adds noindex when data is unavailable.

import { useParams, Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { getSeedQuote } from "@/lib/seo/quoteSeed";
import { useEffect, useState } from "react";
import { SeoLayout } from "./SeoLayout";
import { SeoHead } from "./SeoHead";
import {
  FaqBlock,
  InternalLinkGrid,
  SeoContentSections,
  StatGrid,
} from "./seoPrimitives";
import { INDICATORS, resolveStockTicker } from "@/lib/seo/assetCatalog";
import { fetchSeoQuote, type SeoQuote } from "@/lib/seo/fetchSeoQuote";
import { buildAssetContent } from "@/lib/seo/contentBuilder";
import {
  breadcrumbSchema,
  faqSchema,
  financialProductSchema,
  organizationSchema,
} from "@/lib/seo/schema";
import { canonicalUrl, ogImageUrl } from "@/lib/seo/seoConfig";
import {
  popularIndicators,
  popularStrategies,
  relatedStocks,
} from "@/lib/seo/relatedLinks";

export default function StockSeoPage() {
  const { ticker = "" } = useParams();
  const meta = resolveStockTicker(ticker);
  // Build-time seed (last daily close) so the initial HTML carries a real price.
  const [seed] = useState(() => getSeedQuote(meta?.symbol));
  const [quote, setQuote] = useState<SeoQuote | null>(seed);
  const [isLive, setIsLive] = useState(false);
  const [loaded, setLoaded] = useState(!!seed);

  useEffect(() => {
    if (!meta) return;
    let cancel = false;
    fetchSeoQuote(meta.symbol).then((q) => {
      if (!cancel) {
        if (q) {
          setQuote(q);
          setIsLive(true);
        }
        setLoaded(true);
      }
    });
    return () => {
      cancel = true;
    };
  }, [meta?.symbol]);

  if (!meta) return <StockNotFound ticker={ticker} />;

  const currency = meta.region === "india" ? "INR" : "USD";
  const overview = {
    name: meta.name,
    symbol: meta.symbol.replace(".NS", ""),
    kind: "stock" as const,
    sector: meta.sector,
    region: meta.region,
    exchange: meta.region === "india" ? "NSE" : "NASDAQ/NYSE",
    currency,
    price: quote?.price,
    changePct: quote?.changePct,
    dayHigh: quote?.dayHigh,
    dayLow: quote?.dayLow,
    weekHigh52: quote?.weekHigh52,
    weekLow52: quote?.weekLow52,
    volume: quote?.volume,
    marketCap: quote?.marketCap,
    peRatio: quote?.peRatio,
    dividendYield: quote?.dividendYield,
  };
  const content = buildAssetContent(overview);
  // Only noindex if the page really has no data AND initial fetch completed.
  const noindex = loaded && !quote && !content.indexable;
  const pathname = `/stocks/${ticker.toLowerCase()}`;
  const url = canonicalUrl(pathname);

  const priceStr =
    quote?.price !== undefined
      ? new Intl.NumberFormat("en-IN", {
          style: "currency",
          currency,
          maximumFractionDigits: 2,
        }).format(quote.price)
      : "—";
  const changeStr =
    quote?.changePct !== undefined
      ? `${quote.changePct >= 0 ? "+" : ""}${quote.changePct.toFixed(2)}%`
      : "—";

  const breadcrumbs = [
    { name: "Home", url: canonicalUrl("/") },
    { name: meta.region === "india" ? "Indian market" : "US market", url: canonicalUrl(meta.region === "india" ? "/market/india" : "/market/us") },
    { name: `${meta.name} (${overview.symbol})`, url },
  ];

  const schemas = [
    organizationSchema(),
    breadcrumbSchema(breadcrumbs),
    faqSchema(content.faqs),
    financialProductSchema({
      name: overview.name,
      ticker: overview.symbol,
      description: content.metaDescription,
      url,
      exchange: overview.exchange,
      currency,
      price: overview.price,
    }),
  ];

  const stats = [
    { label: "Price", value: priceStr },
    { label: "Day change", value: changeStr },
    { label: "52W range", value:
        quote?.weekLow52 !== undefined && quote?.weekHigh52 !== undefined
          ? `${quote.weekLow52.toFixed(2)} – ${quote.weekHigh52.toFixed(2)}`
          : "—" },
    { label: "Market cap", value: quote?.marketCap ? formatBigMoney(quote.marketCap, currency) : "—" },
  ];

  // Link the indicators a reader would apply to this chart to their own
  // explanatory pages. Per-ticker indicator URLs stay routable but are not
  // linked or listed: they would multiply the crawlable page count without
  // saying anything the indicator page and the live chart do not already.
  const subAnalysis = ["rsi", "macd", "moving-average", "bollinger-bands", "fibonacci", "support-resistance"];
  const subAnalysisLinks = subAnalysis
    .map((slug) => {
      const indicator = INDICATORS.find((i) => i.slug === slug);
      return indicator
        ? { href: `/indicator/${indicator.slug}`, label: indicator.name, sub: "How to read it" }
        : null;
    })
    .filter((l): l is { href: string; label: string; sub: string } => l !== null);

  return (
    <SeoLayout breadcrumbs={breadcrumbs} ctaHref={`/#/stock/${encodeURIComponent(meta.symbol)}`} ctaLabel="Open in app">
      <SeoHead
        title={content.seoTitle}
        description={content.metaDescription}
        pathname={pathname}
        noindex={noindex}
        schemas={schemas}
        image={ogImageUrl({ kind: "stock", symbol: meta.symbol })}
      />

      <h1 className="text-3xl md:text-4xl font-bold tracking-tight">{content.h1}</h1>
      <p className="mt-3 text-muted-foreground max-w-3xl">{content.intro}</p>
      <StatGrid items={stats} />
      {!isLive && seed?.asOf && (
        <p className="mt-2 text-xs text-muted-foreground">
          Last available daily close as of{" "}
          {new Date(seed.asOf * 1000).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}.
          Live prices load in the app.
        </p>
      )}

      <div className="mt-6 flex flex-wrap gap-2">
        <a
          href={`/#/stock/${encodeURIComponent(meta.symbol)}`}
          className="inline-flex items-center rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90"
        >
          View live chart & AI Insight →
        </a>
        <a
          href={`/#/stock/${encodeURIComponent(meta.symbol)}`}
          className="inline-flex items-center rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted/50"
        >
          Paper-trade {overview.symbol}
        </a>
      </div>

      <SeoContentSections sections={content.sections} />

      <InternalLinkGrid
        heading={`Technical analysis for ${overview.symbol}`}
        items={subAnalysisLinks}
        id="analysis"
      />

      <InternalLinkGrid
        heading={`Similar ${meta.sector} stocks`}
        items={relatedStocks(meta.symbol)}
        id="similar"
      />

      {/* Side-by-side comparison URLs remain routable, but are intentionally
          not linked from asset pages: they would add thousands of near-identical
          pages to the crawlable graph without adding information a reader
          cannot get from the two asset pages themselves. */}

      <InternalLinkGrid
        heading="Popular indicators"
        items={popularIndicators()}
        id="indicators"
      />

      <InternalLinkGrid
        heading="Popular strategies"
        items={popularStrategies()}
        id="strategies"
      />

      <FaqBlock items={content.faqs} id="faq" />
    </SeoLayout>
  );
}

function StockNotFound({ ticker }: { ticker: string }) {
  return (
    <SeoLayout breadcrumbs={[{ name: "Home", url: canonicalUrl("/") }]} ctaHref="/#/" ctaLabel="Open app">
      <Helmet>
        <title>Stock not found | Algo Insight</title>
        <meta name="robots" content="noindex,follow" />
      </Helmet>
      <h1 className="text-3xl font-bold tracking-tight">Stock not found</h1>
      <p className="mt-3 text-muted-foreground">
        We don't have a page for "{ticker.toUpperCase()}". Browse the{" "}
        <Link className="underline" to="/directory/stocks-india">Indian stock directory</Link> or the{" "}
        <Link className="underline" to="/directory/stocks-us">US stock directory</Link>.
      </p>
    </SeoLayout>
  );
}

function formatBigMoney(n: number, currency: string) {
  const sym = currency === "INR" ? "₹" : "$";
  const abs = Math.abs(n);
  if (abs >= 1e12) return `${sym}${(n / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sym}${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sym}${(n / 1e6).toFixed(2)}M`;
  return `${sym}${n.toFixed(2)}`;
}

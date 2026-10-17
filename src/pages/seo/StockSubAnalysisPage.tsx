// Sub-analysis page for a single stock — e.g. /stocks/aapl/rsi.
// Renders an educational explanation of the indicator/topic PLUS the
// current per-stock reading context. This is Phase-1 lightweight; deeper
// live indicator rendering lands in a subsequent phase.

import { useParams, Navigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { SeoLayout } from "./SeoLayout";
import { SeoHead } from "./SeoHead";
import { FaqBlock, InternalLinkGrid, SeoSection, StatGrid } from "./seoPrimitives";
import { resolveStockTicker, INDICATORS, STRATEGIES, STOCK_SUB_ANALYSIS } from "@/lib/seo/assetCatalog";
import { fetchSeoQuote } from "@/lib/seo/fetchSeoQuote";
import { canonicalUrl } from "@/lib/seo/seoConfig";
import {
  articleSchema,
  breadcrumbSchema,
  faqSchema,
  organizationSchema,
  type FaqItem,
} from "@/lib/seo/schema";
import { relatedStocks, popularIndicators } from "@/lib/seo/relatedLinks";

const SUB_TITLES: Record<string, { title: string; short: string; explainer: string }> = {
  rsi: {
    title: "RSI (14) Analysis",
    short: "Relative Strength Index (14)",
    explainer:
      "RSI is a bounded momentum oscillator (0–100) computed from average up-closes vs average down-closes over the lookback. Readings above 70 are historically labelled overbought and below 30 oversold; divergence between price and RSI often precedes momentum shifts.",
  },
  macd: {
    title: "MACD (12/26/9) Analysis",
    short: "MACD (12/26/9)",
    explainer:
      "MACD is the difference between the 12- and 26-period EMAs, plotted with a 9-period signal line and histogram. Crossovers, zero-line breaks and histogram slope are used to gauge trend strength and momentum inflection.",
  },
  "moving-average": {
    title: "Moving Average Analysis",
    short: "Moving Averages (20 / 50 / 200)",
    explainer:
      "Simple and exponential moving averages smooth price into a directional line. Short/long crossovers (like the 50/200 golden cross) and price vs MA position are widely watched trend proxies.",
  },
  "bollinger-bands": {
    title: "Bollinger Bands Analysis",
    short: "Bollinger Bands (20, 2σ)",
    explainer:
      "A 20-period moving average with bands set two standard deviations above and below. Band width contracts and expands with volatility; touches and breakouts are studied for mean reversion and continuation setups.",
  },
  fibonacci: {
    title: "Fibonacci Retracement Analysis",
    short: "Fibonacci Retracements",
    explainer:
      "Horizontal levels at 23.6%, 38.2%, 50%, 61.8% and 78.6% of a swing range. Traders watch these zones as potential support/resistance during pullbacks in an existing trend.",
  },
  "support-resistance": {
    title: "Support & Resistance Analysis",
    short: "Support & Resistance",
    explainer:
      "Horizontal zones where prior buying or selling pressure repeatedly reversed price. Multi-touch levels tend to matter more than single-touch reactions and often coincide with round numbers and prior swing extremes.",
  },
  "price-prediction": {
    title: "Price Prediction Context",
    short: "AI Price Prediction Context",
    explainer:
      "Algo Insight does NOT publish price targets. This page shows the observational directional bias (BULLISH / BEARISH / NEUTRAL BIAS) from the current technical picture — not a forecast, and not investment advice.",
  },
  "paper-trading": {
    title: "Paper Trading Guide",
    short: "Paper Trading",
    explainer:
      "Practise long or short positions with virtual capital, live prices and the same P&L math as a real broker. Algo Insight resets your simulator any time so you can iterate strategies risk-free.",
  },
  backtest: {
    title: "Backtest Ideas",
    short: "Backtesting",
    explainer:
      "Simulate a strategy on historical data to see how it would have performed. Algo Insight's Backtest tab supports moving-average crossover, RSI, MACD and custom rule sets across multiple timeframes.",
  },
};

export default function StockSubAnalysisPage() {
  const { ticker = "", topic = "" } = useParams();
  const meta = resolveStockTicker(ticker);
  const sub = SUB_TITLES[topic.toLowerCase()];
  const [quote, setQuote] = useState<Awaited<ReturnType<typeof fetchSeoQuote>>>(null);

  useEffect(() => {
    if (!meta) return;
    fetchSeoQuote(meta.symbol).then(setQuote);
  }, [meta?.symbol]);

  if (!meta || !sub || !STOCK_SUB_ANALYSIS.includes(topic as (typeof STOCK_SUB_ANALYSIS)[number]))
    return <Navigate to={`/stocks/${ticker.toLowerCase()}`} replace />;

  const sym = meta.symbol.replace(".NS", "");
  const pathname = `/stocks/${ticker.toLowerCase()}/${topic.toLowerCase()}`;
  const url = canonicalUrl(pathname);
  const currency = meta.region === "india" ? "INR" : "USD";
  const priceStr = quote?.price
    ? new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(quote.price)
    : "—";
  const changeStr =
    quote?.changePct !== undefined
      ? `${quote.changePct >= 0 ? "+" : ""}${quote.changePct.toFixed(2)}%`
      : "—";
  const bias =
    quote?.changePct === undefined
      ? "NEUTRAL"
      : quote.changePct > 1
      ? "BULLISH"
      : quote.changePct < -1
      ? "BEARISH"
      : "NEUTRAL";

  const title = `${meta.name} (${sym}) ${sub.title} — Algo Insight`;
  const description = `${sub.short} for ${meta.name} (${sym}). Live price ${priceStr}, ${changeStr}. Educational, non-advisory analysis on Algo Insight.`;

  const faqs: FaqItem[] = [
    { q: `What does ${sub.short.split(" ")[0]} tell me about ${sym}?`, a: `${sub.explainer} On ${sym} specifically, the intraday move of ${changeStr} produces a ${bias} BIAS reading, which is directional context — not a trade signal.` },
    { q: `Is ${sub.short} a buy or sell signal for ${sym}?`, a: `No. Algo Insight explicitly does not publish buy/sell signals. Indicators like ${sub.short} are used alongside price action, volume and macro context to build a research view.` },
    { q: `Where can I see live ${sub.short} on ${sym}?`, a: `Open ${sym} in the Algo Insight app to view live ${sub.short} on any chart timeframe with 1D, 1W, 1M, 3M, 1Y and multi-year ranges.` },
  ];

  const breadcrumbs = [
    { name: "Home", url: canonicalUrl("/") },
    { name: `${meta.name} (${sym})`, url: canonicalUrl(`/stocks/${ticker.toLowerCase()}`) },
    { name: sub.short, url },
  ];

  const schemas = [
    organizationSchema(),
    breadcrumbSchema(breadcrumbs),
    faqSchema(faqs),
    articleSchema({ headline: title, description, url }),
  ];

  const stats = [
    { label: "Price", value: priceStr },
    { label: "Day change", value: changeStr },
    { label: "Observational bias", value: `${bias} BIAS` },
    { label: "Sector", value: meta.sector },
  ];

  const otherIndicatorLinks = STOCK_SUB_ANALYSIS
    .filter((t) => t !== topic)
    .map((t) => ({
      href: `/stocks/${ticker.toLowerCase()}/${t}`,
      label: `${sym} ${t.replace(/-/g, " ")}`,
    }));

  return (
    <SeoLayout breadcrumbs={breadcrumbs} ctaHref={`/#/stock/${encodeURIComponent(meta.symbol)}`} ctaLabel="Open in app">
      {/* Kept for users but not a search landing page: thin per-ticker variant
          of the indicator explainer. Excluded from the sitemap too. */}
      <SeoHead title={title} description={description} pathname={pathname} schemas={schemas} noindex />
      <h1 className="text-3xl md:text-4xl font-bold tracking-tight">{`${meta.name} (${sym}) — ${sub.title}`}</h1>
      <p className="mt-3 text-muted-foreground max-w-3xl">{sub.explainer}</p>
      <StatGrid items={stats} />

      <SeoSection heading="Observational bias, not a signal">
        <p>The current {sub.short} context on {sym} maps to a <strong>{bias} BIAS</strong> based on the intraday move of {changeStr}. Algo Insight surfaces these observations as research context. They are not price targets, buy or sell recommendations, or investment advice.</p>
      </SeoSection>

      <SeoSection heading={`How to read ${sub.short}`}>
        <p>{sub.explainer} No single indicator is decisive; combine {sub.short} with price action, volume, and higher-timeframe trend to build a research view. Use the Algo Insight paper-trading simulator to test how {sub.short} would behave on {sym} before ever risking real capital.</p>
      </SeoSection>

      <InternalLinkGrid heading={`Other analysis for ${sym}`} items={otherIndicatorLinks} />
      <InternalLinkGrid heading="Related indicators" items={popularIndicators()} />
      <InternalLinkGrid heading={`Similar ${meta.sector} stocks`} items={relatedStocks(meta.symbol)} />

      <FaqBlock items={faqs} />
    </SeoLayout>
  );
}

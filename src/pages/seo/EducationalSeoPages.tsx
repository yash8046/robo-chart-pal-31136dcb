// Purely educational hub pages for indicators and strategies.
// Content is stable (no live prices), so these are pure prerender candidates.

import { Navigate, useParams, Link } from "react-router-dom";
import { SeoLayout } from "./SeoLayout";
import { SeoHead } from "./SeoHead";
import { FaqBlock, InternalLinkGrid, SeoSection } from "./seoPrimitives";
import { INDICATORS, STRATEGIES, US_STOCK_UNIVERSE_SAMPLE } from "@/lib/seo/assetCatalog";
import { articleSchema, breadcrumbSchema, faqSchema, organizationSchema, type FaqItem } from "@/lib/seo/schema";
import { canonicalUrl } from "@/lib/seo/seoConfig";

// Not importing US_STOCK_UNIVERSE directly to keep bundle small — re-export
// a slim sample from assetCatalog instead. If missing, fall back to []
const stockSample = (US_STOCK_UNIVERSE_SAMPLE ?? []) as { symbol: string; name: string }[];

export function IndicatorSeoPage() {
  const { slug = "" } = useParams();
  const meta = INDICATORS.find((i) => i.slug === slug.toLowerCase());
  if (!meta) return <Navigate to="/learn" replace />;
  const pathname = `/indicator/${meta.slug}`;
  const url = canonicalUrl(pathname);
  const title = `${meta.name} — Explained with Examples & Formula | AlgoInsight`;
  const description = `Learn how ${meta.name} works, how to read it, common signals and how to apply it on live charts in AlgoInsight. Non-advisory technical analysis guide.`;
  const faqs: FaqItem[] = [
    { q: `What is ${meta.name}?`, a: meta.summary },
    { q: `How do I use ${meta.name} on AlgoInsight?`, a: `Open any stock, ETF, index or crypto chart in the AlgoInsight app, tap Indicators, and add ${meta.name}. You can then adjust the parameters and read the values in real time.` },
    { q: `Is ${meta.name} a buy or sell signal?`, a: `No single indicator is a buy or sell signal. ${meta.name} is one input among many — combine it with price action, higher-timeframe context and volume before drawing conclusions.` },
  ];
  const breadcrumbs = [
    { name: "Home", url: canonicalUrl("/") },
    { name: "Learn", url: canonicalUrl("/learn") },
    { name: meta.name, url },
  ];
  const schemas = [organizationSchema(), breadcrumbSchema(breadcrumbs), faqSchema(faqs), articleSchema({ headline: title, description, url })];
  const applyLinks = stockSample.slice(0, 6).map((s) => ({
    href: `/stocks/${s.symbol.toLowerCase()}/${meta.slug === "moving-average" || meta.slug === "rsi" || meta.slug === "macd" || meta.slug === "bollinger-bands" || meta.slug === "fibonacci" || meta.slug === "support-resistance" ? meta.slug : "rsi"}`,
    label: `${meta.name.split(" ")[0]} on ${s.symbol}`,
  }));
  return (
    <SeoLayout breadcrumbs={breadcrumbs}>
      <SeoHead title={title} description={description} pathname={pathname} schemas={schemas} />
      <h1 className="text-3xl md:text-4xl font-bold tracking-tight">{meta.name}</h1>
      <p className="mt-3 text-muted-foreground max-w-3xl">{meta.summary}</p>
      <SeoSection heading="How it works">
        <p>{meta.summary} It belongs to the <strong>{meta.category.replace("-", " ")}</strong> family of indicators.</p>
      </SeoSection>
      <SeoSection heading="How to read it">
        <p>Read the indicator in the context of the broader trend and volatility regime. Look for confluence with support/resistance, higher-timeframe direction, and volume — a single reading is rarely enough to act on. AlgoInsight lets you overlay {meta.name} on any timeframe from 1 minute to monthly.</p>
      </SeoSection>
      <SeoSection heading="Applied on real charts">
        <p>Open a live chart in AlgoInsight to see {meta.name} calculated in real time on the ticker of your choice. Practise reading it inside the paper-trading simulator before risking real capital anywhere else.</p>
      </SeoSection>
      <InternalLinkGrid heading="Apply on popular stocks" items={applyLinks} />
      <InternalLinkGrid heading="Other indicators" items={INDICATORS.filter((i) => i.slug !== meta.slug).slice(0, 6).map((i) => ({ href: `/indicator/${i.slug}`, label: i.name }))} />
      <FaqBlock items={faqs} />
    </SeoLayout>
  );
}

export function StrategySeoPage() {
  const { slug = "" } = useParams();
  const meta = STRATEGIES.find((s) => s.slug === slug.toLowerCase());
  if (!meta) return <Navigate to="/learn" replace />;
  const pathname = `/strategy/${meta.slug}`;
  const url = canonicalUrl(pathname);
  const title = `${meta.name} — Rules, Setup & Backtest Ideas | AlgoInsight`;
  const description = `Understand ${meta.name}: entry & exit framework, signal filters and how to test it on live charts in AlgoInsight. Non-advisory strategy guide.`;
  const faqs: FaqItem[] = [
    { q: `What is the ${meta.name}?`, a: meta.summary },
    { q: `Does the ${meta.name} always work?`, a: `No strategy works in every market regime. The ${meta.name} performs best in specific conditions — trending vs. ranging, high vs. low volatility — and you should backtest it on the timeframe and asset you care about before drawing any conclusions.` },
    { q: `Can I backtest the ${meta.name} in AlgoInsight?`, a: `Yes. Open the Backtest tab in the AlgoInsight app, pick the strategy template, tune the parameters, and run it across your chosen ticker and timeframe.` },
  ];
  const breadcrumbs = [
    { name: "Home", url: canonicalUrl("/") },
    { name: "Learn", url: canonicalUrl("/learn") },
    { name: meta.name, url },
  ];
  const schemas = [organizationSchema(), breadcrumbSchema(breadcrumbs), faqSchema(faqs), articleSchema({ headline: title, description, url })];
  return (
    <SeoLayout breadcrumbs={breadcrumbs}>
      <SeoHead title={title} description={description} pathname={pathname} schemas={schemas} />
      <h1 className="text-3xl md:text-4xl font-bold tracking-tight">{meta.name}</h1>
      <p className="mt-3 text-muted-foreground max-w-3xl">{meta.summary}</p>
      <SeoSection heading="Setup framework">
        <p>{meta.summary} Combine the trigger with a trend filter (higher-timeframe moving average, ADX &gt; 25) and an exit rule (opposite-side crossover, ATR trailing stop, or fixed-R take-profit) before considering it a full strategy.</p>
      </SeoSection>
      <SeoSection heading="Test before you trade">
        <p>Run the {meta.name} through AlgoInsight&apos;s backtest engine on the asset and timeframe you actually plan to trade. Look at max drawdown, win rate, and equity-curve smoothness — not just the headline return.</p>
      </SeoSection>
      <SeoSection heading="Risk & disclaimer">
        <p>Historical backtest performance does not guarantee future results. AlgoInsight is a research and paper-trading platform and does not provide investment advice.</p>
      </SeoSection>
      <InternalLinkGrid heading="Other strategies" items={STRATEGIES.filter((s) => s.slug !== meta.slug).slice(0, 6).map((s) => ({ href: `/strategy/${s.slug}`, label: s.name }))} />
      <FaqBlock items={faqs} />
    </SeoLayout>
  );
}

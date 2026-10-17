// Browsable A-Z directories. Every public research page on Algo Insight is
// reachable by clicking from /directory — no page exists only inside the
// sitemap. Paginated with real crawlable URLs (/directory/:slug/page/2)
// rather than query strings, and rendered by the prerenderer as static HTML.

import { Navigate, Link, useParams } from "react-router-dom";
import { SeoLayout } from "./SeoLayout";
import { SeoHead } from "./SeoHead";
import { InternalLinkGrid, SeoSection } from "./seoPrimitives";
import { directoryNotes } from "@/lib/seo/directoryNotes";
import { canonicalUrl } from "@/lib/seo/seoConfig";
import { breadcrumbSchema, organizationSchema } from "@/lib/seo/schema";
import type { InternalLink } from "@/lib/seo/relatedLinks";
import {
  CRYPTO_ASSETS,
  ETF_ASSETS,
  EXCHANGES,
  INDEX_ASSETS,
  INDIA_TOP_STOCKS,
  INDICATORS,
  SECTORS,
  STRATEGIES,
} from "@/lib/seo/assetCatalog";
import { US_STOCK_UNIVERSE } from "@/data/usStockUniverse";

const PAGE_SIZE = 60;

interface DirectoryDef {
  slug: string;
  title: string;
  heading: string;
  description: string;
  intro: string;
  items: () => InternalLink[];
}

const sortByLabel = (a: InternalLink, b: InternalLink) => a.label.localeCompare(b.label);

export const DIRECTORIES: DirectoryDef[] = [
  {
    slug: "stocks-india",
    title: "All Indian Stocks (NSE) — Live Prices, Charts and Analysis Directory",
    heading: "Indian stocks (NSE) directory",
    description:
      "A-Z directory of every Indian NSE stock covered on Algo Insight, with live prices, charts, technical analysis and non-advisory AI insight on each page.",
    intro:
      "These are the NSE-listed companies covered on Algo Insight, including the NIFTY 50 and SENSEX heavyweights. Each page carries the live quote in rupees, day and 52-week ranges, market capitalisation, sector context, exchange mechanics and an observational AI Insight. Indian equities trade 09:15–15:30 IST on a T+1 settlement cycle.",
    items: () =>
      INDIA_TOP_STOCKS.map((s) => ({
        href: `/stocks/${s.ticker}`,
        label: s.name,
        sub: `${s.symbol.replace(".NS", "")} · ${s.sector ?? "NSE"}`,
      })).sort(sortByLabel),
  },
  {
    slug: "stocks-us",
    title: "All US Stocks — Live Prices, Charts and Analysis Directory",
    heading: "US stocks directory",
    description:
      "A-Z directory of every US-listed stock covered on Algo Insight, with live prices, charts, technical analysis and non-advisory AI insight on each page.",
    intro:
      "These are the NASDAQ and NYSE-listed companies covered on Algo Insight, spanning mega-cap index constituents through mid-caps. Each page carries the live quote, day and 52-week ranges, market capitalisation and valuation statistics, sector drivers and an observational AI Insight. US equities trade 09:30–16:00 ET, with pre-market and after-hours sessions either side.",
    items: () =>
      US_STOCK_UNIVERSE.map((s) => ({
        href: `/stocks/${s.symbol.toLowerCase()}`,
        label: s.name,
        sub: `${s.symbol} · ${s.sector ?? "US"}`,
      })).sort(sortByLabel),
  },
  {
    slug: "crypto",
    title: "All Cryptocurrencies — Live Prices, Charts and Analysis Directory",
    heading: "Cryptocurrency directory",
    description:
      "Directory of every cryptocurrency covered on Algo Insight, with live prices in rupees and dollars, charts, technical context and non-advisory AI insight.",
    intro:
      "Cryptocurrency pages use public spot-market data and trade continuously — 24 hours a day, every day, with no market holidays. Prices are shown converted to Indian rupees at live mid-market rates. Volatility here is materially higher than in equities, and these markets are unregulated in many jurisdictions.",
    items: () =>
      CRYPTO_ASSETS.map((c) => ({
        href: `/crypto-asset/${c.slug}`,
        label: c.name,
        sub: c.symbol,
      })).sort(sortByLabel),
  },
  {
    slug: "etf",
    title: "ETF Directory — Live Prices, Holdings Context and Charts",
    heading: "ETF directory",
    description:
      "Directory of exchange-traded funds covered on Algo Insight, with live prices, charts and plain-language explanations of what each fund tracks.",
    intro:
      "Exchange-traded funds trade intraday like a single stock while holding a basket of underlying assets. Each page covers the live price, the range, and what the fund is designed to track — always read the fund's own prospectus for holdings, expense ratio and index methodology.",
    items: () =>
      ETF_ASSETS.map((e) => ({ href: `/etf/${e.ticker}`, label: e.name, sub: e.symbol })).sort(sortByLabel),
  },
  {
    slug: "indices",
    title: "Market Index Directory — NIFTY, SENSEX, S&P 500, NASDAQ and More",
    heading: "Index directory",
    description:
      "Directory of Indian and global market indices tracked on Algo Insight, with live levels, charts and constituent context.",
    intro:
      "Indices measure a market rather than a company: they cannot be bought directly, and their level reflects the weighted movement of their constituents. These pages show the live level, the range, and how the index is built.",
    items: () =>
      INDEX_ASSETS.map((i) => ({ href: `/indices/${i.slug}`, label: i.name, sub: i.symbol })).sort(sortByLabel),
  },
  {
    slug: "sectors",
    title: "Sector Directory — Stocks Grouped by Industry",
    heading: "Sector directory",
    description:
      "Browse stocks by sector on Algo Insight — technology, financials, healthcare, energy, consumer, industrials and more, each with the drivers that move it.",
    intro:
      "Sector pages group companies that respond to the same forces — interest rates for financials, crude prices for energy, product cycles for technology. Reading a stock alongside its sector explains far more of its movement than the chart alone.",
    items: () => SECTORS.map((s) => ({ href: `/sector/${s.slug}`, label: s.name })).sort(sortByLabel),
  },
  {
    slug: "exchanges",
    title: "Exchange Directory — NSE, BSE, NASDAQ and NYSE",
    heading: "Exchange directory",
    description:
      "Trading hours, settlement cycles, holidays and listed coverage for the NSE, BSE, NASDAQ and NYSE on Algo Insight.",
    intro:
      "Each exchange page sets out trading hours, settlement, the regulator, holiday behaviour and the assets we cover on it.",
    items: () => EXCHANGES.map((e) => ({ href: `/exchange/${e.slug}`, label: e.name })).sort(sortByLabel),
  },
  {
    slug: "indicators",
    title: "Technical Indicator Guides — RSI, MACD, Bollinger Bands and More",
    heading: "Indicator directory",
    description:
      "Plain-language guides to technical indicators: what each one measures, how it is calculated, how it is read and where it fails.",
    intro:
      "Indicators are measurements, not instructions. Each guide explains what the indicator actually computes, the settings in common use, how traders read it, and — importantly — the market conditions in which it misleads.",
    items: () =>
      INDICATORS.map((i) => ({ href: `/indicator/${i.slug}`, label: i.name, sub: i.category })).sort(sortByLabel),
  },
  {
    slug: "strategies",
    title: "Trading Strategy Guides — Crossovers, Breakouts and Reversals",
    heading: "Strategy directory",
    description:
      "Educational explanations of rule-based trading strategies, how to backtest them on Algo Insight, and their known weaknesses.",
    intro:
      "These guides describe how a rule-based setup is defined and tested. They are educational descriptions, not recommendations, and every one of them fails in some market conditions — which is exactly why the backtester exists.",
    items: () => STRATEGIES.map((s) => ({ href: `/strategy/${s.slug}`, label: s.name })).sort(sortByLabel),
  },
];

function findDirectory(slug?: string) {
  return DIRECTORIES.find((d) => d.slug === slug) ?? null;
}

export function DirectoryIndexPage() {
  const pathname = "/directory";
  const breadcrumbs = [
    { name: "Home", url: canonicalUrl("/") },
    { name: "Directory", url: canonicalUrl(pathname) },
  ];
  return (
    <SeoLayout breadcrumbs={breadcrumbs}>
      <SeoHead
        title="Directory — Every Stock, Crypto, ETF and Index on Algo Insight"
        description="Browse every research page on Algo Insight: Indian NSE stocks, US stocks, cryptocurrencies, ETFs, indices, sectors, exchanges, indicator guides and strategy guides."
        pathname={pathname}
        schemas={[organizationSchema(), breadcrumbSchema(breadcrumbs)]}
      />
      <h1 className="text-3xl md:text-4xl font-bold tracking-tight">Full directory</h1>
      <p className="mt-3 max-w-3xl text-muted-foreground">
        Everything published on Algo Insight, listed. Pick a market to browse it A-Z, or a learning section to start
        with the mechanics. Each asset page carries live pricing, the statistics for that asset, how and where it
        trades, what tends to move it, and an observational AI Insight — never a recommendation.
      </p>

      <InternalLinkGrid
        heading="Browse by market"
        items={DIRECTORIES.slice(0, 7).map((d) => ({
          href: `/directory/${d.slug}`,
          label: d.heading.replace(" directory", ""),
          sub: `${d.items().length} pages`,
        }))}
      />

      <InternalLinkGrid
        heading="Learn"
        items={DIRECTORIES.slice(7).map((d) => ({
          href: `/directory/${d.slug}`,
          label: d.heading.replace(" directory", ""),
          sub: `${d.items().length} guides`,
        }))}
      />

      <InternalLinkGrid
        heading="Markets overview"
        items={[
          { href: "/market/india", label: "Indian market", sub: "NSE & BSE" },
          { href: "/market/us", label: "US market", sub: "NASDAQ & NYSE" },
          { href: "/market/crypto", label: "Crypto market", sub: "24/7" },
          { href: "/learn", label: "Learn hub", sub: "Indicators & strategies" },
        ]}
      />

      <SeoSection heading="What is on an asset page">
        <p>
          Each stock, cryptocurrency, ETF and index page follows the same order so you always know where to look: the live
          quote and day change first, then the day and 52-week ranges, then the statistics the data provider supplies for
          that asset — market capitalisation, and for equities the price-to-earnings ratio and dividend yield where
          available. After the numbers come the parts that need explaining: where and when the asset trades, how it settles,
          what has historically moved it, and how to read its chart. An observational AI Insight closes the page.
        </p>
      </SeoSection>

      <SeoSection heading="How this content is produced">
        <p>
          Prices and statistics come from public market-data feeds for equities, ETFs and indices, and from public crypto
          spot-market feeds — and refresh when the page loads and while it stays open. The written context around them is
          assembled from that live data together with reference material about the exchange, sector and asset type. AI
          Insights are labelled as such and are observational: they describe directional pressure as a bias, never as a
          buy, sell or price target. Our{" "}
          <a href="/editorial-policy" className="underline">editorial and AI content policy</a> sets out exactly what is
          generated, what is written and what we will not publish.
        </p>
      </SeoSection>

      <SeoSection heading="What this site does not do">
        <p>
          Algo Insight does not execute trades, hold client money or custody any asset. It is not a broker, an exchange or a
          registered investment adviser, and nothing published here is personal financial advice. Trading in the app uses
          virtual capital only. If you are deciding what to do with real money, speak to a licensed professional in your
          jurisdiction — and read the <a href="/disclaimer" className="underline">disclaimer</a> and{" "}
          <a href="/terms" className="underline">terms of use</a> first.
        </p>
      </SeoSection>
    </SeoLayout>
  );
}

export function DirectoryListPage() {
  const { slug, page } = useParams();
  const dir = findDirectory(slug);
  const pageNum = Math.max(1, Number(page ?? 1) || 1);

  if (!dir) return <Navigate to="/directory" replace />;

  const all = dir.items();
  const totalPages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  if (pageNum > totalPages) return <Navigate to={`/directory/${dir.slug}`} replace />;

  const items = all.slice((pageNum - 1) * PAGE_SIZE, pageNum * PAGE_SIZE);
  const pathname = pageNum === 1 ? `/directory/${dir.slug}` : `/directory/${dir.slug}/page/${pageNum}`;
  const suffix = pageNum > 1 ? ` — Page ${pageNum}` : "";

  const breadcrumbs = [
    { name: "Home", url: canonicalUrl("/") },
    { name: "Directory", url: canonicalUrl("/directory") },
    { name: dir.heading, url: canonicalUrl(`/directory/${dir.slug}`) },
  ];

  return (
    <SeoLayout breadcrumbs={breadcrumbs}>
      <SeoHead
        title={`${dir.title}${suffix}`}
        // Each page of a paginated list needs its own description: repeating
        // one description across pages 1..n reads as duplicate metadata. Name
        // the slice of the alphabet this page actually holds.
        description={
          pageNum > 1
            ? `${dir.description} Page ${pageNum} of ${totalPages}, listing ${items[0]?.label ?? ""} to ${items[items.length - 1]?.label ?? ""}.`
            : dir.description
        }
        pathname={pathname}
        schemas={[organizationSchema(), breadcrumbSchema(breadcrumbs)]}
      />
      <h1 className="text-3xl md:text-4xl font-bold tracking-tight">
        {dir.heading}
        {suffix}
      </h1>
      <p className="mt-3 max-w-3xl text-muted-foreground">{dir.intro}</p>
      <p className="mt-2 text-xs text-muted-foreground">
        {all.length} pages{totalPages > 1 ? ` · page ${pageNum} of ${totalPages}` : ""}
      </p>

      <InternalLinkGrid heading="All pages" items={items} />

      {pageNum === 1 &&
        directoryNotes(dir.slug).map((n) => (
          <SeoSection key={n.heading} heading={n.heading}>
            <p>{n.body}</p>
          </SeoSection>
        ))}

      {pageNum === 1 && (
        <InternalLinkGrid
          heading="Related pages"
          items={[
            { href: "/directory", label: "Full directory", sub: "All sections" },
            { href: "/market/india", label: "Indian market", sub: "NSE & BSE" },
            { href: "/market/us", label: "US market", sub: "NASDAQ & NYSE" },
            { href: "/market/crypto", label: "Crypto market", sub: "24/7" },
            { href: "/editorial-policy", label: "Editorial & AI policy", sub: "How this content is made" },
            { href: "/disclaimer", label: "Disclaimer", sub: "Non-advisory" },
          ]}
        />
      )}

      {totalPages > 1 && (
        <nav aria-label="Pagination" className="mt-8 flex flex-wrap gap-2 text-sm">
          {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
            <Link
              key={n}
              to={n === 1 ? `/directory/${dir.slug}` : `/directory/${dir.slug}/page/${n}`}
              aria-current={n === pageNum ? "page" : undefined}
              className={`rounded-md border px-3 py-1.5 ${
                n === pageNum ? "border-primary text-primary font-semibold" : "border-border/60 hover:bg-muted/50"
              }`}
            >
              {n}
            </Link>
          ))}
        </nav>
      )}
    </SeoLayout>
  );
}

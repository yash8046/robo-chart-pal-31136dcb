// Public content homepage ("/") and the educational "Learn" hub ("/learn").
// On the web build this is what visitors and crawlers see at the root; the
// authenticated app continues to live behind the hash router at "/#/".

import { SeoLayout } from "./SeoLayout";
import { SeoHead } from "./SeoHead";
import { InternalLinkGrid, SeoSection, FaqBlock } from "./seoPrimitives";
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
import { organizationSchema, websiteSchema, breadcrumbSchema, faqSchema } from "@/lib/seo/schema";
import { canonicalUrl } from "@/lib/seo/seoConfig";
import BrandWordmark from "@/components/BrandWordmark";
import { Link } from "react-router-dom";

interface HomeOpts {
  variant: "home" | "learn";
}

const HOME_FAQS = [
  {
    q: "Is AlgoInsight free to use?",
    a: "Yes. Browsing every research page, chart and learning guide on this website is free and needs no account. Creating a free account adds the paper-trading simulator, watchlists, alerts and a daily allowance of AI Insight credits. Paid plans exist only for people who want a larger daily allowance of AI analyses.",
  },
  {
    q: "Does AlgoInsight tell me what to buy?",
    a: "No, and it never will. We are not a SEBI-registered investment adviser or an SEC-registered broker-dealer, and we are not permitted to advise you. Our AI commentary describes directional pressure as BULLISH, BEARISH or NEUTRAL BIAS from observable data, with no targets, no stop levels and no signals.",
  },
  {
    q: "Is real money involved anywhere?",
    a: "No. Every trade on AlgoInsight is simulated with virtual capital. We never connect to a broker, never place a real order, and never ask for brokerage credentials or bank details.",
  },
  {
    q: "Where do the prices come from?",
    a: "Stock, ETF and index data comes from public market-data feeds, primarily Yahoo Finance. Cryptocurrency data comes from Binance public market data. Foreign assets are converted to Indian rupees using live mid-market exchange rates. Data can be delayed, so confirm any price with your own broker before acting on it.",
  },
  {
    q: "How is the analysis on each page written?",
    a: "Live market data is combined with reference material our team writes and maintains — exchange mechanics, holiday calendars, sector drivers, liquidity characteristics and chart-reading guidance — and assembled per asset, then checked against compliance rules that forbid advisory language. The full method is published on our editorial and AI content policy page.",
  },
  {
    q: "Which markets are covered?",
    a: "Indian equities listed on the NSE (including NIFTY 50 and SENSEX constituents), US equities on the NASDAQ and NYSE, major Indian and global indices, widely held ETFs, and the most liquid cryptocurrency pairs.",
  },
];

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
  const schemas = [
    organizationSchema(),
    websiteSchema(),
    breadcrumbSchema(breadcrumbs),
    ...(isLearn ? [] : [faqSchema(HOME_FAQS)]),
  ];

  return (
    <SeoLayout breadcrumbs={isLearn ? breadcrumbs : []}>
      <SeoHead title={title} description={description} pathname={pathname} schemas={schemas} />
      <h1 className="text-3xl md:text-4xl font-bold tracking-tight">
        {isLearn ? "Learn technical analysis" : <><BrandWordmark /> <span>— research every market</span></>}
      </h1>
      <p className="mt-3 text-muted-foreground max-w-3xl">{description}</p>

      {!isLearn && (
        <>
          <div className="mt-6 flex flex-wrap gap-2">
            <Link
              to="/directory"
              className="inline-flex items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
            >
              Browse all research pages
            </Link>
            <Link
              to="/learn"
              className="inline-flex items-center rounded-md border border-border px-4 py-2 text-sm font-medium hover:bg-muted/50"
            >
              Start with the basics
            </Link>
          </div>

          <SeoSection heading="What you can do here">
            <p>
              AlgoInsight is a market-research and practice platform for Indian and US equities, ETFs, indices and
              cryptocurrencies. It is built for the person who wants to understand a market before risking money in
              it, and it deliberately stops short of telling anyone what to do.
            </p>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                <strong>Read a page per asset.</strong> Live price, day and 52-week ranges, market capitalisation and
                valuation statistics, where and when it trades, what tends to move it, and an observational AI
                Insight.
              </li>
              <li>
                <strong>Study the chart.</strong> Candlestick, line, area and Heikin-Ashi rendering from one minute to
                monthly, more than sixty drawing tools, magnet snapping to OHLC values, and oscillators on their own
                scale so the price axis stays readable.
              </li>
              <li>
                <strong>Practise with virtual capital.</strong> The paper-trading simulator tracks simulated positions
                against live prices, with running profit and loss — and without a brokerage account.
              </li>
              <li>
                <strong>Test an idea instead of assuming it.</strong> The backtester replays rule-based setups over
                historical data so you can see how they behaved across past sessions.
              </li>
              <li>
                <strong>Learn the mechanics.</strong> Every indicator and strategy has a plain-language guide covering
                what it measures, how it is read, and when it misleads.
              </li>
            </ul>
          </SeoSection>

          <SeoSection heading="How to use this site">
            <p>
              Start with the market you follow — <Link to="/market/india">Indian equities</Link>,{" "}
              <Link to="/market/us">US equities</Link> or <Link to="/market/crypto">crypto</Link> — or go straight to
              the <Link to="/directory">full directory</Link> and browse A-Z. On an asset page, read the size and
              liquidity profile before the chart: a mega-cap index constituent and a small-cap behave completely
              differently even when the pattern looks identical. Then check where the price sits inside its 52-week
              range for context, and use the technical section as a measurement rather than an instruction.
            </p>
            <p>
              If you are new to charts, read two or three <Link to="/learn">indicator guides</Link> first. Nothing on
              this site requires an account; the simulator and personalised watchlists do.
            </p>
          </SeoSection>

          <InternalLinkGrid heading="Browse by market" items={[
            { href: "/directory/stocks-india", label: "All Indian stocks", sub: "NSE · rupees" },
            { href: "/directory/stocks-us", label: "All US stocks", sub: "NASDAQ & NYSE" },
            { href: "/directory/crypto", label: "All cryptocurrencies", sub: "24/7 markets" },
            { href: "/directory/etf", label: "All ETFs", sub: "Baskets & themes" },
            { href: "/directory/indices", label: "All indices", sub: "NIFTY, SENSEX, S&P 500" },
            { href: "/directory/sectors", label: "All sectors", sub: "Industry groups" },
          ]} />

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

      {isLearn && (
        <SeoSection heading="How to work through these guides">
          <p>
            Read the trend guides before the oscillators: moving averages and Supertrend describe direction, while RSI,
            MACD and Stochastic describe momentum inside that direction, and momentum readings mean very different
            things depending on which way the trend is running. Once two or three guides make sense, open the same
            indicator on a live chart, then test the rule set in the backtester before it ever influences a decision.
          </p>
          <p>
            Every guide here is educational. None of them is a recommendation, and each one names the conditions in
            which the tool fails — because that is the part most tutorials leave out.
          </p>
        </SeoSection>
      )}

      <SeoSection heading="About AlgoInsight">
        <p>
          AlgoInsight is an independent market-research and paper-trading product for US stocks, Indian NSE stocks,
          ETFs, indices and cryptocurrencies, available as a website and as native Android and iOS apps. Practise with
          virtual capital, study live charts, and read observational AI Insights on any ticker. AlgoInsight is not a
          SEBI-registered investment adviser or an SEC-registered broker-dealer, holds no client funds and places no
          real orders — nothing on this site is investment advice.
        </p>
        <p>
          More about who builds it and where the data comes from is on the <Link to="/about">about page</Link>; how the
          pages are produced is set out in the <Link to="/editorial-policy">editorial and AI content policy</Link>. To
          report an error or ask anything, <Link to="/contact">contact us</Link>.
        </p>
      </SeoSection>

      {!isLearn && <FaqBlock items={HOME_FAQS} id="faq" />}
    </SeoLayout>
  );
}

// Public content homepage ("/") and the educational "Learn" hub ("/learn").
// On the web build this is what visitors and crawlers see at the root; the
// authenticated app continues to live behind the hash router at "/#/".
//
// The homepage blends the animated product landing aesthetic (scroll reveals,
// pure-CSS product previews, staggered hero) with the indexable written
// content and internal linking every public page needs. Everything renders
// during static prerendering: no browser-only APIs at module scope, and the
// reveal animation starts in its visible state when IntersectionObserver is
// unavailable, so the static HTML is never blank.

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
import { Reveal } from "@/components/landing/Reveal";
import {
  ChartPreview,
  PortfolioPreview,
  InsightPreview,
  BacktestPreview,
} from "@/components/landing/ProductPreviews";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";

interface HomeOpts {
  variant: "home" | "learn";
}

const PLAY_URL = "https://play.google.com/store/apps/details?id=com.algo.insight";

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

/** Product pillars — each pairs a written explanation with a live-token preview. */
const PILLARS = [
  {
    eyebrow: "Charts",
    title: "A chart you can actually work on",
    body:
      "Candlestick, line, area and Heikin-Ashi rendering from one-minute to monthly timeframes, more than sixty drawing tools, magnet snapping to OHLC values, and oscillators on their own scale so the price axis stays readable. Drawings save per symbol, so the levels you mark today are still there next session.",
    href: "/indicator/rsi",
    linkLabel: "Read the indicator guides",
    Preview: ChartPreview,
    reverse: false,
  },
  {
    eyebrow: "Paper trading",
    title: "Practise with virtual capital, not yours",
    body:
      "Every account starts with simulated funds. Positions mark against live market prices, so running profit and loss behaves like the real thing — without a brokerage account, without a real order and without money at risk. No broker credentials are ever requested.",
    href: "/directory/stocks-india",
    linkLabel: "Pick a stock to study",
    Preview: PortfolioPreview,
    reverse: true,
  },
  {
    eyebrow: "AI Insight",
    title: "Observations, never recommendations",
    body:
      "The AI layer reads structure, regime and pattern context from public market data and reports what it sees as a BULLISH, BEARISH or NEUTRAL BIAS. There are no targets, no stop levels and no calls, because we are not licensed to give advice and will not pretend otherwise.",
    href: "/editorial-policy",
    linkLabel: "How our AI content is governed",
    Preview: InsightPreview,
    reverse: false,
  },
  {
    eyebrow: "Backtesting",
    title: "Test the idea before you trust it",
    body:
      "Replay a rule-based setup over historical sessions and read the equity curve, drawdown and trade log together. A backtest cannot model slippage, spread widening or your own behaviour after three losses — which is exactly why reading the drawdown matters more than the win rate.",
    href: "/directory/strategies",
    linkLabel: "Browse strategy guides",
    Preview: BacktestPreview,
    reverse: true,
  },
] as const;

const STEPS = [
  { n: "01", t: "Read a page", d: "Open any asset and read the live quote, ranges, statistics and what moves it. No account needed." },
  { n: "02", t: "Study the chart", d: "Mark levels, add indicators on their own scale, and switch timeframes to see whether a pattern holds up." },
  { n: "03", t: "Simulate, then review", d: "Place a simulated position or backtest a rule, then read what actually happened before real money is ever involved." },
];

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">{children}</div>;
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
  const schemas = [
    organizationSchema(),
    websiteSchema(),
    breadcrumbSchema(breadcrumbs),
    ...(isLearn ? [] : [faqSchema(HOME_FAQS)]),
  ];

  return (
    <SeoLayout breadcrumbs={isLearn ? breadcrumbs : []}>
      <SeoHead title={title} description={description} pathname={pathname} schemas={schemas} />

      {isLearn ? (
        <>
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight">Learn technical analysis</h1>
          <p className="mt-3 text-muted-foreground max-w-3xl">{description}</p>
        </>
      ) : (
        <>
          {/* ---------------- Hero ---------------- */}
          <section className="relative pt-6 sm:pt-12">
            <div
              aria-hidden
              className="pointer-events-none absolute left-1/2 top-0 -z-10 h-[380px] w-[min(900px,100%)] -translate-x-1/2 rounded-[50%] opacity-60"
              style={{ background: "radial-gradient(50% 50% at 50% 0%, hsl(var(--primary) / 0.14), transparent 70%)" }}
            />
            <div className="max-w-3xl">
              <div
                className="lp-hero-line inline-flex items-center gap-2 rounded-full border border-border/70 px-3 py-1 text-[11px] font-medium text-muted-foreground"
                style={{ ["--lp-delay" as string]: "0ms" }}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                Market research · Paper trading · Non-advisory
              </div>

              <h1
                className="mt-6 font-semibold tracking-[-0.03em]"
                style={{ fontSize: "clamp(2.2rem, 1.4rem + 3.8vw, 4rem)", lineHeight: 1.04 }}
              >
                <span className="lp-hero-line" style={{ ["--lp-delay" as string]: "80ms" }}>
                  Learn the market
                </span>
                <br />
                <span className="lp-hero-line" style={{ ["--lp-delay" as string]: "200ms" }}>
                  <span className="lp-underline text-primary" style={{ ["--lp-delay" as string]: "700ms" }}>
                    without the risk
                  </span>
                </span>
              </h1>

              <p
                className="lp-hero-line mt-6 max-w-2xl text-[15px] leading-relaxed text-muted-foreground sm:text-lg"
                style={{ ["--lp-delay" as string]: "320ms" }}
              >
                <BrandWordmark /> publishes a research page for every stock, cryptocurrency, ETF and index it covers —
                live pricing, ranges and statistics, where and when the asset trades, what has historically moved it, and
                an observational AI Insight. Practise on any of them with virtual capital instead of yours.
              </p>

              <div
                className="lp-hero-line mt-8 grid w-full max-w-xl grid-cols-1 gap-2.5 sm:flex sm:w-auto sm:max-w-none sm:flex-row sm:items-center sm:gap-3"
                style={{ ["--lp-delay" as string]: "400ms" }}
              >
                <Link
                  to="/directory"
                  className="glass-cta group inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-6 text-center text-[14.5px] font-semibold text-primary-foreground sm:w-auto"
                >
                  Browse research pages
                  <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                </Link>
                <div className="grid w-full grid-cols-1 gap-2.5 sm:flex sm:w-auto sm:gap-3">
                  <Link
                    to="/learn"
                    className="glass-pill inline-flex min-h-12 w-full items-center justify-center rounded-full px-6 text-center text-[14px] font-medium text-foreground sm:w-auto"
                  >
                    Start with the basics
                  </Link>
                  <a
                    href="/?app=1#/"
                    className="glass-pill inline-flex min-h-12 w-full items-center justify-center rounded-full px-6 text-center text-[14px] font-medium text-foreground sm:w-auto"
                  >
                    Open the app
                  </a>
                </div>
              </div>

              <p
                className="lp-hero-line mt-5 text-[11px] leading-relaxed text-muted-foreground/70"
                style={{ ["--lp-delay" as string]: "480ms" }}
              >
                Simulated trading only · Not investment advice · No brokerage account or card required
              </p>
            </div>

            {/* Product showcase */}
            <Reveal delay={120} className="mt-12 sm:mt-16">
              <div className="grid gap-4 lg:grid-cols-[1.55fr_1fr] lg:items-start">
                <ChartPreview />
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
                  <PortfolioPreview />
                  <InsightPreview className="hidden sm:block" />
                </div>
              </div>
            </Reveal>
          </section>

          {/* ---------------- What you can do ---------------- */}
          <section id="features" className="scroll-mt-20 pt-20 sm:pt-28">
            <Reveal className="max-w-2xl">
              <Eyebrow>What this is</Eyebrow>
              <h2
                className="mt-2 font-semibold tracking-tight"
                style={{ fontSize: "clamp(1.6rem, 1.1rem + 2vw, 2.4rem)", lineHeight: 1.14 }}
              >
                A research surface first, a practice ground second
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
                AlgoInsight covers Indian and US equities, ETFs, indices and cryptocurrencies. It is built for the person
                who wants to understand a market before risking money in it, and it deliberately stops short of telling
                anyone what to do — no targets, no calls, no signals.
              </p>
            </Reveal>

            <div className="mt-14 space-y-20 sm:space-y-28">
              {PILLARS.map(({ eyebrow, title: t, body, href, linkLabel, Preview, reverse }, i) => (
                <div key={eyebrow} className="grid items-center gap-8 lg:grid-cols-2 lg:gap-16">
                  <Reveal delay={reverse ? 80 : 0} className={reverse ? "lg:order-2" : undefined}>
                    <Eyebrow>{eyebrow}</Eyebrow>
                    <h3 className="mt-3 text-xl font-semibold tracking-tight sm:text-2xl">{t}</h3>
                    <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground sm:text-base">{body}</p>
                    <Link
                      to={href}
                      className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
                    >
                      {linkLabel} <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </Reveal>
                  <Reveal delay={reverse ? 0 : 80} className={reverse ? "lg:order-1" : undefined}>
                    <Preview />
                  </Reveal>                </div>
              ))}
            </div>
          </section>

          {/* ---------------- How to use the site ---------------- */}
          <section className="pt-20 sm:pt-28">
            <Reveal className="max-w-2xl">
              <Eyebrow>Getting started</Eyebrow>
              <h2
                className="mt-2 font-semibold tracking-tight"
                style={{ fontSize: "clamp(1.6rem, 1.1rem + 2vw, 2.4rem)", lineHeight: 1.14 }}
              >
                How to use this site
              </h2>
            </Reveal>
            <div className="relative mt-12 grid gap-10 sm:grid-cols-3 sm:gap-8">
              <div aria-hidden className="lp-rule absolute left-0 right-0 top-[13px] hidden h-px sm:block" />
              {STEPS.map((s, i) => (
                <Reveal key={s.n} delay={i * 100} className="relative">
                  <div className="flex items-center gap-3 sm:block">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary/12 text-[11px] font-semibold text-primary ring-4 ring-background">
                      {s.n}
                    </span>
                    <h3 className="text-base font-semibold tracking-tight sm:mt-5">{s.t}</h3>
                  </div>
                  <p className="mt-2 max-w-xs text-sm leading-relaxed text-muted-foreground">{s.d}</p>
                </Reveal>
              ))}
            </div>

            <Reveal className="mt-10 max-w-3xl text-sm leading-relaxed text-muted-foreground sm:text-base">
              <p>
                Start with the market you follow — <Link to="/market/india" className="underline">Indian equities</Link>,{" "}
                <Link to="/market/us" className="underline">US equities</Link> or{" "}
                <Link to="/market/crypto" className="underline">crypto</Link> — or go straight to the{" "}
                <Link to="/directory" className="underline">full directory</Link> and browse A-Z. On an asset page, read
                the size and liquidity profile before the chart: a mega-cap index constituent and a small-cap behave
                completely differently even when the pattern looks identical. Then check where the price sits inside its
                52-week range for context, and treat the technical section as a measurement rather than an instruction.
              </p>
              <p className="mt-3">
                If charts are new to you, read two or three{" "}
                <Link to="/learn" className="underline">indicator guides</Link> first. Nothing on this website requires
                an account; the simulator, watchlists and alerts do.
              </p>
            </Reveal>
          </section>

          {/* ---------------- Browse ---------------- */}
          <section className="pt-20 sm:pt-28">
            <Reveal className="max-w-2xl">
              <Eyebrow>Browse</Eyebrow>
              <h2
                className="mt-2 font-semibold tracking-tight"
                style={{ fontSize: "clamp(1.6rem, 1.1rem + 2vw, 2.4rem)", lineHeight: 1.14 }}
              >
                Every page, reachable by clicking
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
                Nothing here exists only inside the sitemap. Each directory lists its pages A-Z, paginated with real
                crawlable URLs, and every asset page links back to its sector, exchange and market.
              </p>
            </Reveal>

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
          </section>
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

      {!isLearn && (
        <>
          <FaqBlock items={HOME_FAQS} id="faq" />

          {/* ---------------- Closing CTA ---------------- */}
          <Reveal className="relative my-16 overflow-hidden rounded-3xl border border-border/60 px-6 py-14 text-center sm:px-12 sm:py-20">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-40"
              style={{ background: "radial-gradient(60% 100% at 50% 100%, hsl(var(--primary) / 0.12), transparent 70%)" }}
            />
            <h2
              className="mx-auto max-w-2xl font-semibold tracking-[-0.02em]"
              style={{ fontSize: "clamp(1.6rem, 1.1rem + 2.4vw, 2.8rem)", lineHeight: 1.12 }}
            >
              Read first. <span className="text-primary">Practise second.</span>
            </h2>
            <p className="mx-auto mt-4 max-w-md text-sm leading-relaxed text-muted-foreground">
              Every research page is free to read without an account. The simulator adds virtual capital so an idea can
              be tested before it ever costs anything.
            </p>
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <a
                href="/?app=1#/"
                className="inline-flex h-12 w-full max-w-xs items-center justify-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground transition-transform duration-200 hover:opacity-90 active:scale-[0.98] sm:w-auto"
              >
                Open the app <ArrowRight className="h-4 w-4" />
              </a>
              <a
                href={PLAY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-12 w-full max-w-xs items-center justify-center gap-2 rounded-full border border-border px-6 text-sm font-medium transition-colors hover:bg-muted/60 sm:w-auto"
              >
                Android app on Google Play
              </a>
            </div>
            <p className="mt-4 text-[11px] text-muted-foreground/70">
              Simulated trading only. Nothing on this page is investment advice.
            </p>
          </Reveal>
        </>
      )}
    </SeoLayout>
  );
}

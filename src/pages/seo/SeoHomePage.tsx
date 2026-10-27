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
import { SeoSection, FaqBlock } from "./seoPrimitives";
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
import { Button } from "@/components/ui/button";
import { StoreLinks } from "@/components/landing/StoreLinks";
import { WEB_APP_URL } from "@/lib/storeLinks";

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
    a: "No. Every trade on AlgoInsight is virtual with virtual capital. We never connect to a broker, never place a real order, and never ask for brokerage credentials or bank details.",
  },
  {
    q: "Where do the prices come from?",
    a: "Stock, ETF and index data comes from public market-data feeds. Cryptocurrency data comes from public spot-market feeds. Foreign assets are converted to Indian rupees using live mid-market exchange rates. Data can be delayed, so confirm any price with your own broker before acting on it.",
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
    href: "/learn",
    linkLabel: "Start learning",
    Preview: ChartPreview,
    reverse: false,
  },
  {
    eyebrow: "Paper trading",
    title: "Practise with virtual capital, not yours",
    body:
      "Every account starts with virtual funds. Positions mark against live market prices, so running profit and loss behaves like the real thing — without a brokerage account, without a real order and without money at risk. No broker credentials are ever requested.",
    href: "/?app=1#/",
    linkLabel: "Open the paper-trading app",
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
    href: "/learn",
    linkLabel: "Read the learning guides",
    Preview: BacktestPreview,
    reverse: true,
  },
] as const;

const STEPS = [
  { n: "01", t: "Read a page", d: "Open any asset and read the live quote, ranges, statistics and what moves it. No account needed." },
  { n: "02", t: "Study the chart", d: "Mark levels, add indicators on their own scale, and switch timeframes to see whether a pattern holds up." },
  { n: "03", t: "Practise, then review", d: "Place a virtual position or backtest a rule, then read what actually happened before real money is ever involved." },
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
          <section className="website-hero">
            <div className="max-w-3xl">
              <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                AlgoInsight · Market research & virtual trading
              </div>
              <h1 className="mt-5">Learn the market<br /><span className="text-primary">without the risk</span></h1>
              <p className="mt-5 max-w-[640px] text-base leading-7 text-muted-foreground sm:text-lg">
                Explore stocks, ETFs, indices, and cryptocurrencies through detailed market data, historical statistics, and research tools. Test your ideas with virtual capital before putting real money at risk.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Button asChild className="website-button h-12 px-6 font-semibold"><Link to="/learn">Explore market basics <ArrowRight /></Link></Button>
                <Button asChild variant="outline" className="website-button website-secondary h-12 px-6"><a href={WEB_APP_URL}>Open the app <ArrowRight /></a></Button>
              </div>
              <p className="mt-3 text-xs leading-5 text-muted-foreground">Virtual-money trading only · Not investment advice</p>
              <div className="mt-5"><StoreLinks /></div>
            </div>
            <div className="website-preview grid gap-4 lg:grid-cols-[1.55fr_1fr] lg:items-start">
              <ChartPreview />
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1"><PortfolioPreview /><InsightPreview /></div>
            </div>
          </section>

          {/* ---------------- What you can do ---------------- */}
          <section id="features" className="scroll-mt-20 pt-20 sm:pt-28">
            <Reveal className="max-w-2xl">
              <Eyebrow>What this is</Eyebrow>
              <h2
                className="mt-2 font-semibold tracking-tight"
                style={{ fontSize: "32px", lineHeight: 1.14 }}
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
                style={{ fontSize: "32px", lineHeight: 1.14 }}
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
                Open any chart in the app and read the size and liquidity profile before the pattern: a mega-cap
                index constituent and a small-cap behave completely differently even when the pattern looks
                identical. Then check where the price sits inside its 52-week range for context, and treat every
                technical reading as a measurement rather than an instruction.
              </p>
              <p className="mt-3">
                If charts are new to you, start with the{" "}
                <Link to="/learn" className="underline">learning guides</Link> first. Nothing on this website requires
                an account; the simulator, watchlists and alerts do.
              </p>
            </Reveal>
          </section>
        </>
      )}

      {isLearn && (
        <SeoSection heading="Guides we are writing">
          <p>
            We retired an older set of automatically generated indicator and strategy pages because they were too
            thin to be useful. They are being replaced with a small number of fully hand-written guides, each one
            covering what the tool measures, when it works, and — just as important — the conditions in which it
            fails. The first guides in progress:
          </p>
          <ul className="mt-3 list-disc space-y-1.5 pl-5">
            <li>RSI — momentum measurement, divergence, and why overbought is not a sell signal</li>
            <li>MACD — what the crossover actually says, and where it lags</li>
            <li>Moving averages — trend context, the golden cross, and whipsaw risk</li>
            <li>Breakouts — volume confirmation and false-break behaviour</li>
            <li>Paper trading — how to practise a rule set before real money is involved</li>
          </ul>
          <p className="mt-3">
            Each guide is published only when it is complete and reviewed against our{" "}
            <Link to="/editorial-policy" className="underline">editorial and AI content policy</Link>.
          </p>
        </SeoSection>
      )}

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
          <section className="my-16 border-y border-border py-12">
            <div className="flex flex-wrap items-center justify-between gap-8">
              <div><h2 className="text-3xl font-semibold">Read first. <span className="text-primary">Practise second.</span></h2>
                <p className="mt-3 max-w-lg text-sm leading-6 text-muted-foreground">Study the market, test an idea with virtual capital, and review what happened.</p>
              </div>
              <Button asChild className="website-button h-12 px-6"><a href={WEB_APP_URL}>Open the app <ArrowRight /></a></Button>
            </div>
            <p className="mt-5 text-xs text-muted-foreground">Virtual-money trading only. Nothing on this page is investment advice.</p>
          </section>
        </>
      )}
    </SeoLayout>
  );
}

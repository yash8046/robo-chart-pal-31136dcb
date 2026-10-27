// Public homepage and Learn lessons. Website-only client-rendered content; native app routing is unchanged.

import { SeoLayout } from "./SeoLayout";
import { SeoHead } from "./SeoHead";
import { SeoSection, FaqBlock } from "./seoPrimitives";
import { organizationSchema, websiteSchema, breadcrumbSchema, faqSchema } from "@/lib/seo/schema";
import { canonicalUrl } from "@/lib/seo/seoConfig";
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
import LearnLessons from "./LearnLessons";

interface HomeOpts {
  variant: "home" | "learn";
}

const HOME_FAQS = [
  {
    q: "Is AlgoInsight free to use?",
    a: "Reading this website and its lessons is free and needs no account. The app offers account-based practice portfolios, watchlists, alerts and AI credits. Paid plans and credit packs are optional; check the Credits page in the app for current access and limits.",
  },
  {
    q: "Does AlgoInsight tell me what to buy?",
    a: "No, and it never will. We are not a SEBI-registered investment adviser or an SEC-registered broker-dealer, and we are not permitted to advise you. Our AI commentary describes directional pressure as BULLISH, BEARISH or NEUTRAL BIAS from observable data, with no targets, no stop levels and no signals.",
  },
  {
    q: "Is real money involved anywhere?",
    a: "Market positions use virtual capital, not real trading funds. AlgoInsight does not connect to a broker or place real exchange orders. Optional subscriptions and AI credit packs are real purchases, separate from practice balances.",
  },
  {
    q: "Where do the prices come from?",
    a: "The app obtains stock, ETF and index data through Yahoo Finance and crypto data through Binance spot-market services. Currency conversion uses separate exchange-rate feeds. Quotes and cached history can be delayed or unavailable; they are not guaranteed executable prices. See our methodology for limitations.",
  },
  {
    q: "How is the analysis on each page written?",
    a: "This website contains product information and educational explanations, not automatically generated per-asset research articles. AI Insights inside the app are generated from supplied market context and prompts. They can be incomplete or wrong and should not be assumed to have received individual human review. Our editorial policy explains the boundaries.",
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
      "Every account starts with virtual funds. Positions track available market quotes and practice charges, so you can inspect running profit and loss — without a brokerage account, without a real order and without money at risk. No broker credentials are ever requested.",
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
      "Replay a rule-based setup over historical sessions and read the equity curve, drawdown and trade log together. Commission and slippage settings describe assumptions, not real fills. Inspect the costs, drawdown and trade log together; historical results do not predict future outcomes.",
    href: "/learn",
    linkLabel: "Read the learning guides",
    Preview: BacktestPreview,
    reverse: true,
  },
] as const;

const STEPS = [
  { n: "01", t: "Read the basics", d: "Start with the Learn lessons on costs, indicators and backtest assumptions. No account needed." },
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
    ? "Learn Paper Trading, Indicators & Backtests — AlgoInsight"
    : "AlgoInsight — Market Learning & Paper Trading";
  const description = isLearn
    ? "Worked lessons on paper-trading costs, moving averages, RSI, MACD and backtest drawdown. Hypothetical examples, sources and limitations."
    : "Learn market concepts and practise with virtual money. Explore AlgoInsight’s charts, paper trading and observational AI tools, not investment advice.";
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
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight">Learn market concepts</h1>
          <p className="mt-3 text-muted-foreground max-w-3xl">{description}</p>
        </>
      ) : (
        <>
          {/* ---------------- Hero ---------------- */}
          <section className="website-hero">
            <div className="website-hero-copy">
              <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                AlgoInsight · Market research & virtual trading
              </div>
              <h1 className="mt-5">Learn the market<br /><span className="text-primary">without the risk</span></h1>
              <p className="website-hero-description mt-6 text-base leading-7 text-muted-foreground">
                Learn market concepts here, then explore stocks and cryptocurrencies in the app through charts and research tools. Practise with virtual capital and understand the limits of historical results.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Button asChild className="website-button h-12 px-6 font-semibold"><Link to="/learn">Explore market basics</Link></Button>
                <Button asChild variant="outline" className="website-button website-secondary h-12 px-6"><a href={WEB_APP_URL}>Open the app</a></Button>
              </div>
              <div className="mt-7"><StoreLinks /></div>
              <p className="mt-5 text-xs leading-5 text-muted-foreground">Virtual-money trading only · Not investment advice</p>
            </div>
            <div className="website-preview">
              <ChartPreview />
              <PortfolioPreview />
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
                an account; practice portfolios, saved watchlists and alerts do.
              </p>
            </Reveal>
          </section>
        </>
      )}

      {isLearn && <LearnLessons />}

      {!isLearn && (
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
      )}

      {!isLearn && (
        <>
          <FaqBlock items={HOME_FAQS} id="faq" />

          {/* ---------------- Closing CTA ---------------- */}
          <section className="my-16 border-y border-border py-12">
            <div className="flex flex-wrap items-center justify-between gap-8">
              <div><h2 className="text-3xl font-semibold">Read first. <span className="text-primary">Practise second.</span></h2>
                <p className="mt-3 max-w-lg text-sm leading-6 text-muted-foreground">Study the market, test an idea with virtual capital, and review what happened.</p>
              </div>
              <Button asChild className="website-button h-12 px-6"><a href={WEB_APP_URL}>Open the app</a></Button>
            </div>
            <p className="mt-5 text-xs text-muted-foreground">Virtual-money trading only. Nothing on this page is investment advice.</p>
          </section>
        </>
      )}
    </SeoLayout>
  );
}

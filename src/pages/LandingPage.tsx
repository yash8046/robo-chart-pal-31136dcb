import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTheme } from 'next-themes';
import { Helmet } from 'react-helmet-async';
import {
  ArrowRight, Sun, Moon, Monitor, Plus, Menu, X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { Reveal } from '@/components/landing/Reveal';
import {
  ChartPreview, PortfolioPreview, InsightPreview, BacktestPreview,
} from '@/components/landing/ProductPreviews';
import BrandLogo from '@/components/BrandLogo';
import BrandWordmark from '@/components/BrandWordmark';

const SITE_URL = 'https://algoinsight.in';
const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.algo.insight';

const FAQS = [
  { q: 'Is AlgoInsight free?', a: 'Yes — core features are free. Optional credits unlock advanced AI insights and higher usage limits.' },
  { q: 'Is this real trading?', a: 'No. AlgoInsight is paper trading only. All P&L is simulated against live market prices for educational purposes.' },
  { q: 'Which markets are supported?', a: 'Indian equities (NSE), US equities, and the top global crypto pairs, all converted to INR.' },
  { q: 'Do you give buy/sell calls?', a: 'No. AlgoInsight is strictly non‑advisory. AI output is observational and labelled as "AI Insight".' },
  { q: 'Is my data safe?', a: 'We never ask for brokerage credentials and never connect to real funds. Auth is handled by industry‑standard providers.' },
];

const METRICS = [
  { v: '10K+', l: 'Tickers' },
  { v: '500+', l: 'Indicators' },
  { v: '60+', l: 'Drawing tools' },
  { v: '24/7', l: 'Crypto' },
];

const CAPABILITIES = [
  { t: 'Levels & achievements', d: 'Earn XP as you trade across 100 levels and 20 achievements.' },
  { t: 'Built‑in education', d: 'Progressive tooltips, an "Explain Chart" action and a guided first‑run tour.' },
  { t: 'Market movers', d: 'Top gainers, losers and most active across India, US and crypto.' },
  { t: 'Smart alerts', d: 'Above/below thresholds on any asset, delivered as push notifications.' },
];

const TESTIMONIALS = [
  { name: 'Rohan S.', role: 'Beginner trader', quote: 'Finally a place to practice strategies without burning real money. The AI commentary is genuinely insightful.' },
  { name: 'Priya M.', role: 'Finance student', quote: 'Cleanest charts I have used on mobile. The backtesting feature is criminally underrated.' },
  { name: 'Arjun K.', role: 'Crypto enthusiast', quote: 'INR conversion on crypto pairs is a small detail that makes a huge difference day‑to‑day.' },
];

function PlayIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M3.6 1.7a1.5 1.5 0 0 0-.6 1.2v18.2c0 .5.2.9.6 1.2l10.5-10.3L3.6 1.7zm11.7 11.5 2.7 2.7-12.2 6.9 9.5-9.6zm5.1-3.3-3.2-1.8-2.9 2.9 2.9 2.9 3.2-1.8c1.1-.6 1.1-2.6 0-3.2zM5.1 1.1l12.2 6.9-2.7 2.7L5.1 1.1z" />
    </svg>
  );
}

function ThemeSwitcher() {
  const { theme, setTheme } = useTheme();
  const current = theme ?? 'system';
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const opts = [
    { key: 'light', Icon: Sun, label: 'Light' },
    { key: 'dark', Icon: Moon, label: 'Dark' },
    { key: 'system', Icon: Monitor, label: 'Auto' },
  ] as const;

  const CurrentIcon = (opts.find((o) => o.key === current) ?? opts[2]).Icon;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-label="Theme"
        aria-haspopup="menu"
        aria-expanded={open}
        className="grid h-9 w-9 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
      >
        <CurrentIcon className="h-4 w-4" />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-40 mt-2 min-w-[140px] rounded-xl border border-border bg-popover/95 p-1 shadow-xl backdrop-blur-xl animate-in fade-in zoom-in-95"
        >
          {opts.map(({ key, Icon, label }) => {
            const active = current === key;
            return (
              <button
                key={key}
                role="menuitemradio"
                aria-checked={active}
                onClick={() => { setTheme(key); setOpen(false); }}
                className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  active ? 'bg-primary/15 text-primary' : 'text-foreground hover:bg-muted'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SectionHeading({
  eyebrow,
  title,
  sub,
  align = 'left',
}: {
  eyebrow?: string;
  title: string;
  sub?: string;
  align?: 'left' | 'center';
}) {
  return (
    <Reveal className={align === 'center' ? 'mx-auto max-w-2xl text-center' : 'max-w-2xl'}>
      {eyebrow && (
        <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">{eyebrow}</div>
      )}
      <h2
        className="mt-2 font-semibold tracking-tight text-foreground"
        style={{ fontSize: 'clamp(1.6rem, 1.1rem + 2vw, 2.5rem)', lineHeight: 1.12 }}
      >
        {title}
      </h2>
      {sub && <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">{sub}</p>}
    </Reveal>
  );
}

function FaqRow({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-border/60">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-start justify-between gap-6 py-5 text-left transition-colors hover:text-primary"
      >
        <span
          className="font-medium tracking-tight"
          style={{ fontSize: 'clamp(0.98rem, 0.9rem + 0.5vw, 1.2rem)' }}
        >
          {q}
        </span>
        <Plus
          className={`mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-300 ${open ? 'rotate-45 text-primary' : ''}`}
        />
      </button>
      <div
        className="grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none"
        style={{ gridTemplateRows: open ? '1fr' : '0fr' }}
      >
        <div className="overflow-hidden">
          <p className="max-w-2xl pb-5 pr-8 text-sm leading-relaxed text-muted-foreground">{a}</p>
        </div>
      </div>
    </div>
  );
}

export default function LandingPage() {
  const { enterGuestMode, user } = useAuth();
  const navigate = useNavigate();
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // The app shell keeps `#root` at 100dvh and an ancestor carries
  // `will-change: transform`, which breaks `position: sticky` against the
  // outer scroller. The landing page therefore owns its own scroll container.
  useEffect(() => {
    const target: HTMLElement | Window = rootRef.current ?? window;
    const read = () =>
      setScrolled((target === window ? window.scrollY : (target as HTMLElement).scrollTop) > 8);
    read();
    target.addEventListener('scroll', read, { passive: true });
    return () => target.removeEventListener('scroll', read);
  }, []);

  const handleGetStarted = () => {
    try { localStorage.setItem('algoinsight_seen_before', '1'); } catch {}
    // Only enter guest mode if the user is NOT already signed in — otherwise
    // we'd kick a real authenticated session into guest mode on every click.
    if (!user) {
      try { enterGuestMode(); } catch {}
    }
    navigate('/', { replace: true });
  };

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQS.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };

  const orgSchema = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'AlgoInsight',
    operatingSystem: 'Android',
    applicationCategory: 'FinanceApplication',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
    description: 'AI‑powered market research and paper trading for Indian and US stocks plus crypto.',
    url: SITE_URL,
    downloadUrl: PLAY_URL,
    softwareVersion: '1.1',
  };

  return (
    <div
      ref={rootRef}
      className="relative h-[100dvh] w-full overflow-y-auto overflow-x-hidden bg-background text-foreground antialiased"
    >
      <Helmet>
        <title>AlgoInsight — AI Market Analysis & Paper Trading for Stocks and Crypto</title>
        <meta
          name="description"
          content="AlgoInsight is an AI‑powered research and paper trading dashboard for Indian (NSE) and US stocks plus crypto. Practice strategies with virtual money — no real risk."
        />
        <link rel="canonical" href={SITE_URL + '/'} />
        <meta property="og:type" content="website" />
        <meta property="og:title" content="AlgoInsight — AI Market Analysis & Paper Trading" />
        <meta
          property="og:description"
          content="Practice strategies with virtual capital, study live charts, and explore AI‑generated market observations."
        />
        <meta property="og:url" content={SITE_URL + '/'} />
        <meta property="og:site_name" content="AlgoInsight" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="AlgoInsight — AI Market Analysis & Paper Trading" />
        <meta
          name="twitter:description"
          content="AI‑powered market research and paper trading for stocks and crypto. Educational only."
        />
        <script type="application/ld+json">{JSON.stringify(faqSchema)}</script>
        <script type="application/ld+json">{JSON.stringify(orgSchema)}</script>
      </Helmet>

      {/* Header */}
      <header
        className="sticky top-0 z-40 px-2 pt-2 sm:px-4 sm:pt-3"
      >
        <div
          className={`glass-nav mx-auto max-w-6xl overflow-hidden rounded-[20px] transition-shadow duration-300 sm:rounded-full ${
            scrolled ? 'shadow-lg' : ''
          }`}
        >
          <div className="flex min-h-14 items-center gap-2 px-2.5 sm:px-4">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-label={mobileMenuOpen ? 'Close navigation' : 'Open navigation'}
              aria-expanded={mobileMenuOpen}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-foreground transition-colors hover:bg-foreground/[0.06] md:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>

            <a aria-label="Algo Insight, top of page" href="#top" className="flex min-w-0 flex-1 items-center gap-2 md:flex-none">
              <BrandLogo className="h-8 w-8 shrink-0 rounded-lg" priority />
              <BrandWordmark className="truncate text-[15px]" />
            </a>

            <nav className="ml-auto mr-1 hidden items-center gap-1 text-[13px] text-muted-foreground md:flex">
              <a href="#features" className="rounded-full px-3 py-2 transition-colors hover:bg-foreground/[0.06] hover:text-foreground">Features</a>
              <a href="#faq" className="rounded-full px-3 py-2 transition-colors hover:bg-foreground/[0.06] hover:text-foreground">FAQ</a>
            </nav>
            <ThemeSwitcher />
            <Link
              to="/login"
              className="glass-cta inline-flex min-h-10 shrink-0 items-center rounded-full px-4 py-2 text-[13px] font-semibold text-primary-foreground"
            >
              Sign in
            </Link>
          </div>

          {mobileMenuOpen && (
            <nav className="grid grid-cols-2 gap-1 border-t border-border/50 p-2 md:hidden" aria-label="Mobile navigation">
              <a href="#features" onClick={() => setMobileMenuOpen(false)} className="rounded-full px-4 py-3 text-center text-sm font-medium text-foreground transition-colors hover:bg-foreground/[0.06]">Features</a>
              <a href="#faq" onClick={() => setMobileMenuOpen(false)} className="rounded-full px-4 py-3 text-center text-sm font-medium text-foreground transition-colors hover:bg-foreground/[0.06]">FAQ</a>
              <a href="/directory" className="rounded-full px-4 py-3 text-center text-sm font-medium text-foreground transition-colors hover:bg-foreground/[0.06]">Research pages</a>
              <a href="/learn" className="rounded-full px-4 py-3 text-center text-sm font-medium text-foreground transition-colors hover:bg-foreground/[0.06]">Learn</a>
            </nav>
          )}
        </div>
      </header>

      <main id="top">
        {/* ---------------- Hero ---------------- */}
        <section className="relative mx-auto max-w-6xl px-4 pb-4 pt-12 sm:px-6 sm:pt-20">
          <div
            aria-hidden
            className="pointer-events-none absolute left-1/2 top-0 -z-10 h-[380px] w-[min(900px,100%)] -translate-x-1/2 rounded-[50%] opacity-60"
            style={{ background: 'radial-gradient(50% 50% at 50% 0%, hsl(var(--primary) / 0.14), transparent 70%)' }}
          />
          <div className="max-w-3xl">
            <div
              className="lp-hero-line inline-flex items-center gap-2 rounded-full border border-border/70 px-3 py-1 text-[11px] font-medium text-muted-foreground"
              style={{ ['--lp-delay' as string]: '0ms' }}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              AI market intelligence · Paper trading
            </div>

            <h1
              className="mt-6 font-semibold tracking-[-0.03em]"
              style={{ fontSize: 'clamp(2.35rem, 1.4rem + 4.2vw, 4.5rem)', lineHeight: 1.03 }}
            >
              <span className="lp-hero-line" style={{ ['--lp-delay' as string]: '80ms' }}>
                Learn the market
              </span>
              <br />
              <span className="lp-hero-line" style={{ ['--lp-delay' as string]: '200ms' }}>
                <span className="lp-underline text-primary" style={{ ['--lp-delay' as string]: '700ms' }}>
                  without the risk
                </span>
              </span>
            </h1>

            <p
              className="lp-hero-line mt-6 max-w-xl text-[15px] leading-relaxed text-muted-foreground sm:text-lg"
              style={{ ['--lp-delay' as string]: '320ms' }}
            >
              <BrandWordmark /> publishes a dedicated research page for every stock, cryptocurrency, ETF and index it
              covers — with live pricing, ranges, market statistics and observational AI Insight. Practise with virtual
              capital instead of yours.
            </p>

            <div
              className="lp-hero-line mt-8 flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:items-center"
              style={{ ['--lp-delay' as string]: '400ms' }}
            >
              <button
                type="button"
                onClick={handleGetStarted}
                className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground transition-transform duration-200 hover:opacity-90 active:scale-[0.98]"
              >
                Get Started Free <ArrowRight className="h-4 w-4" />
              </button>
              <a
                href="#features"
                className="inline-flex h-12 items-center justify-center rounded-full border border-border px-6 text-sm font-medium transition-colors hover:bg-muted/60 active:scale-[0.98]"
              >
                Learn more
              </a>
              <a
                href={PLAY_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Get Algo Insight on Google Play"
                className="inline-flex h-12 items-center justify-center gap-2 rounded-full px-5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                <PlayIcon /> Play Store
              </a>
            </div>

            <p
              className="lp-hero-line mt-5 text-[11px] leading-relaxed text-muted-foreground/70"
              style={{ ['--lp-delay' as string]: '480ms' }}
            >
              Paper trading only · Not financial advice · Available on Android and iOS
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

        {/* ---------------- Metrics strip ---------------- */}
        <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
          <Reveal className="border-y border-border/60">
            <dl className="grid grid-cols-2 divide-border/60 sm:grid-cols-4 sm:divide-x">
              {METRICS.map((m) => (
                <div key={m.l} className="px-2 py-6 text-center sm:py-7">
                  <dt className="sr-only">{m.l}</dt>
                  <dd>
                    <div className="text-2xl font-semibold tracking-tight sm:text-3xl">{m.v}</div>
                    <div className="mt-1 text-[11px] uppercase tracking-[0.14em] text-muted-foreground">{m.l}</div>
                  </dd>
                </div>
              ))}
            </dl>
          </Reveal>
        </section>

        {/* ---------------- Features (editorial) ---------------- */}
        <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-4 sm:px-6">
          <SectionHeading
            eyebrow="Product"
            title="A research desk that fits in your pocket"
            sub="Four capabilities do the heavy lifting — charting, simulated trading, AI observation and backtesting."
          />

          <div className="mt-14 space-y-20 sm:mt-20 sm:space-y-28">
            {/* 1 — Charting */}
            <div className="grid items-center gap-8 lg:grid-cols-2 lg:gap-16">
              <Reveal>
                <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">Charting</div>
                <h3 className="mt-3 text-xl font-semibold tracking-tight sm:text-2xl">
                  Professional charts, built for touch
                </h3>
                <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground sm:text-base">
                  Real‑time NSE and US data with 500+ indicators and 60+ drawing tools — magnet snapping,
                  multi‑pane oscillators and saved layouts included.
                </p>
              </Reveal>
              <Reveal delay={80}><ChartPreview /></Reveal>
            </div>

            {/* 2 — Paper trading */}
            <div className="grid items-center gap-8 lg:grid-cols-2 lg:gap-16">
              <Reveal delay={80} className="lg:order-2">
                <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">Paper trading</div>
                <h3 className="mt-3 text-xl font-semibold tracking-tight sm:text-2xl">
                  Practise with virtual capital
                </h3>
                <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground sm:text-base">
                  Start with ₹1 Cr or $1 L of simulated funds. Positions mark against live prices, so P&amp;L
                  behaves exactly like the real thing — minus the loss.
                </p>
              </Reveal>
              <Reveal className="lg:order-1"><PortfolioPreview /></Reveal>
            </div>

            {/* 3 — AI insights */}
            <div className="grid items-center gap-8 lg:grid-cols-2 lg:gap-16">
              <Reveal>
                <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">AI Insight</div>
                <h3 className="mt-3 text-xl font-semibold tracking-tight sm:text-2xl">
                  Observations, never recommendations
                </h3>
                <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground sm:text-base">
                  AI reads structure, regime and pattern context and reports what it sees as a bias — strictly
                  non‑advisory, with no targets or calls.
                </p>
              </Reveal>
              <Reveal delay={80}><InsightPreview /></Reveal>
            </div>

            {/* 4 — Backtesting */}
            <div className="grid items-center gap-8 lg:grid-cols-2 lg:gap-16">
              <Reveal delay={80} className="lg:order-2">
                <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">Backtesting</div>
                <h3 className="mt-3 text-xl font-semibold tracking-tight sm:text-2xl">
                  Test the idea before you trust it
                </h3>
                <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground sm:text-base">
                  Run multi‑leg strategies over years of history, then read the equity curve, drawdown and
                  trade log side by side. Global crypto pairs are covered 24/7 in INR.
                </p>
              </Reveal>
              <Reveal className="lg:order-1"><BacktestPreview /></Reveal>
            </div>
          </div>
        </section>

        {/* ---------------- How it works ---------------- */}
        <section className="mx-auto max-w-6xl px-4 py-24 sm:px-6 sm:py-32">
          <SectionHeading eyebrow="Getting started" title="Three steps to your first simulated trade" />
          <div className="relative mt-12 grid gap-10 sm:grid-cols-3 sm:gap-8">
            <div aria-hidden className="lp-rule absolute left-0 right-0 top-[13px] hidden h-px sm:block" />
            {[
              { n: '01', t: 'Create account', d: 'Virtual capital lands instantly. No card, no brokerage link.' },
              { n: '02', t: 'Explore the market', d: 'Scan charts, indicators and AI observations across stocks and crypto.' },
              { n: '03', t: 'Simulate trades', d: 'Place positions and watch P&L move against live market prices.' },
            ].map((s, i) => (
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
        </section>

        {/* ---------------- Supporting capabilities ---------------- */}
        <section className="mx-auto max-w-6xl px-4 sm:px-6">
          <SectionHeading eyebrow="And also" title="Everything else that keeps you learning" />
          <div className="mt-10 grid gap-x-12 gap-y-8 sm:grid-cols-2">
            {CAPABILITIES.map((c, i) => (
              <Reveal key={c.t} delay={i * 60} className="border-t border-border/60 pt-5">
                <h3 className="text-[15px] font-medium tracking-tight">{c.t}</h3>
                <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted-foreground">{c.d}</p>
              </Reveal>
            ))}
          </div>
        </section>

        {/* ---------------- Testimonials ---------------- */}
        <section className="mx-auto max-w-6xl px-4 py-24 sm:px-6 sm:py-32">
          <div className="grid gap-10 sm:grid-cols-3 sm:gap-12">
            {TESTIMONIALS.map((t, i) => (
              <Reveal key={t.name} delay={i * 90}>
                <p
                  className="text-[15px] leading-relaxed tracking-tight text-foreground/90"
                  style={{ textWrap: 'pretty' } as never}
                >
                  <span className="mr-0.5 text-primary">“</span>
                  {t.quote}
                  <span className="ml-0.5 text-primary">”</span>
                </p>
                <div className="mt-4 text-[12px] text-muted-foreground">
                  <span className="font-medium text-foreground">{t.name}</span> · {t.role}
                </div>
              </Reveal>
            ))}
          </div>
        </section>

        {/* ---------------- FAQ ---------------- */}
        <section id="faq" className="mx-auto max-w-3xl scroll-mt-20 px-4 sm:px-6">
          <SectionHeading title="Frequently asked" />
          <div className="mt-8 border-t border-border/60">
            {FAQS.map((f) => (
              <FaqRow key={f.q} q={f.q} a={f.a} />
            ))}
          </div>
        </section>

        {/* ---------------- Final CTA ---------------- */}
        <section className="mx-auto max-w-6xl px-4 py-24 sm:px-6 sm:py-32">
          <Reveal className="relative overflow-hidden rounded-3xl border border-border/60 px-6 py-14 text-center sm:px-12 sm:py-20">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-40"
              style={{ background: 'radial-gradient(60% 100% at 50% 100%, hsl(var(--primary) / 0.12), transparent 70%)' }}
            />
            <h2
              className="mx-auto max-w-2xl font-semibold tracking-[-0.02em]"
              style={{ fontSize: 'clamp(1.7rem, 1.1rem + 2.6vw, 3rem)', lineHeight: 1.1 }}
            >
              Learn the market. <span className="text-primary">Practice without the risk.</span>
            </h2>
            <p className="mx-auto mt-4 max-w-md text-sm leading-relaxed text-muted-foreground">
              Create a free account and place your first simulated trade in under a minute.
            </p>
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <button
                type="button"
                onClick={handleGetStarted}
                className="inline-flex h-12 w-full max-w-xs items-center justify-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground transition-transform duration-200 hover:opacity-90 active:scale-[0.98] sm:w-auto"
              >
                Get Started Free <ArrowRight className="h-4 w-4" />
              </button>
              <a
                href={PLAY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-12 w-full max-w-xs items-center justify-center gap-2 rounded-full border border-border px-6 text-sm font-medium transition-colors hover:bg-muted/60 sm:w-auto"
              >
                <PlayIcon /> Download on Play Store
              </a>
            </div>
            <p className="mt-4 text-[11px] text-muted-foreground/70">Available on Android and iOS</p>
          </Reveal>
        </section>
      </main>

      {/* ---------------- Footer ---------------- */}
      <footer className="border-t border-border/50">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <div className="grid gap-10 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <div className="flex items-center gap-2">
                <BrandLogo className="h-7 w-7 rounded-lg" />
                <BrandWordmark className="text-[15px]" />
              </div>
              <p className="mt-3 max-w-sm text-xs leading-relaxed text-muted-foreground">
                AI‑powered market research and paper trading for Indian and US stocks plus crypto.
                Educational only — not investment advice.
              </p>
            </div>

            <div>
              <h4 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-foreground">Product</h4>
              <ul className="mt-4 space-y-2.5 text-xs text-muted-foreground">
                <li><a href="#features" className="transition-colors hover:text-foreground">Features</a></li>
                <li><a href="#faq" className="transition-colors hover:text-foreground">FAQ</a></li>
                <li><a href="https://blog.algoinsight.in" target="_blank" rel="noopener noreferrer" className="transition-colors hover:text-foreground">Blog</a></li>
                <li><a href={PLAY_URL} target="_blank" rel="noopener noreferrer" className="transition-colors hover:text-foreground">Android app</a></li>
              </ul>
            </div>

            <div>
              <h4 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-foreground">Legal</h4>
              <ul className="mt-4 space-y-2.5 text-xs text-muted-foreground">
                <li><a href="/privacy" className="transition-colors hover:text-foreground">Privacy Policy</a></li>
                <li><a href="/terms" className="transition-colors hover:text-foreground">Terms of Service</a></li>
                <li><a href="/disclaimer" className="transition-colors hover:text-foreground">Disclaimer</a></li>
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      const w = window as any;
                      if (w.googlefc?.showConsentTool) {
                        w.googlefc.showConsentTool();
                      } else if (w.__tcfapi) {
                        w.__tcfapi('showConsentTool', 2, () => {});
                      } else if (w.__cmpapi) {
                        w.__cmpapi('showConsentTool', 2, () => {});
                      }
                    }}
                    className="text-left transition-colors hover:text-foreground"
                  >
                    Manage cookie preferences
                  </button>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-12 flex flex-col items-center justify-between gap-3 border-t border-border/50 pt-6 text-[11px] text-muted-foreground sm:flex-row">
            <p>© {new Date().getFullYear()} AlgoInsight. All rights reserved.</p>
            <p className="text-center sm:text-right">Paper trading only · Not financial advice · No real money involved</p>
          </div>
        </div>
      </footer>
    </div>
  );
}

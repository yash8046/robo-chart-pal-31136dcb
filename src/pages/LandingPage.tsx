import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTheme } from 'next-themes';
import { Helmet } from 'react-helmet-async';
import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import {
  Zap, Activity, Bitcoin, BarChart3, FlaskConical, ShieldCheck, ArrowRight,
  Sun, Moon, Monitor, Sparkles, TrendingUp, Brain, LineChart, Target,
  Wallet, Bell, BookOpen, Trophy, Check, Star, Github, Twitter, Mail,
  X, Loader2,
} from 'lucide-react';
import screenChart from '@/assets/landing-screen-chart.jpg';
import screenAi from '@/assets/landing-screen-ai.jpg';
import screenPortfolio from '@/assets/landing-screen-portfolio.jpg';

const SITE_URL = 'https://algoinsight.in';

const GALLERY = [
  { src: screenChart, title: 'Pro charts on mobile', caption: '60+ drawing tools and indicators on real‑time NSE & US data.' },
  { src: screenAi, title: 'AI Insight engine', caption: 'Observational, non‑advisory AI commentary with a confidence gauge.' },
  { src: screenPortfolio, title: 'Virtual portfolio', caption: 'Track P&L, win rate and holdings — entirely with paper money.' },
];

const FAQS = [
  { q: 'Is AlgoInsight free?', a: 'Yes — core features are free. Optional credits unlock advanced AI insights and higher usage limits.' },
  { q: 'Is this real trading?', a: 'No. AlgoInsight is paper trading only. All P&L is simulated against live market prices for educational purposes.' },
  { q: 'Which markets are supported?', a: 'Indian equities (NSE), US equities, and the top crypto pairs from Binance, all converted to INR.' },
  { q: 'Do you give buy/sell calls?', a: 'No. AlgoInsight is strictly non‑advisory. AI output is observational and labelled as "AI Insight".' },
  { q: 'Is my data safe?', a: 'We never ask for brokerage credentials and never connect to real funds. Auth is handled by industry‑standard providers.' },
];

function ThemeSwitcher() {
  const { theme, setTheme } = useTheme();
  const current = theme ?? 'system';
  const opts = [
    { key: 'light', Icon: Sun, label: 'Light' },
    { key: 'dark', Icon: Moon, label: 'Dark' },
    { key: 'system', Icon: Monitor, label: 'Auto' },
  ] as const;
  return (
    <div className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-muted/60 border border-border/50 backdrop-blur">
      {opts.map(({ key, Icon, label }) => {
        const active = current === key;
        return (
          <button
            key={key}
            onClick={() => setTheme(key)}
            aria-label={`${label} theme`}
            title={label}
            className={`p-1.5 rounded-full transition-all ${
              active ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
          </button>
        );
      })}
    </div>
  );
}

// -------- Contact form --------
const ContactSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100),
  email: z.string().trim().email('Enter a valid email').max(255),
  company: z.string().trim().max(120).optional(),
  message: z.string().trim().min(5, 'Tell us a bit more (5+ chars)').max(2000),
  request_type: z.enum(['contact', 'demo']),
});

function ContactSection() {
  const [type, setType] = useState<'contact' | 'demo'>('demo');
  const [form, setForm] = useState({ name: '', email: '', company: '', message: '' });
  const [website, setWebsite] = useState(''); // honeypot
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<'idle' | 'sending' | 'success' | 'error'>('idle');
  const [serverError, setServerError] = useState('');

  const update = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm({ ...form, [k]: e.target.value });
    setErrors((p) => ({ ...p, [k]: '' }));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError('');
    const parsed = ContactSchema.safeParse({ ...form, request_type: type });
    if (!parsed.success) {
      const fieldErrors = parsed.error.flatten().fieldErrors;
      const next: Record<string, string> = {};
      Object.entries(fieldErrors).forEach(([k, v]) => { if (v && v[0]) next[k] = v[0]; });
      setErrors(next);
      return;
    }
    setStatus('sending');
    try {
      const { error } = await supabase.functions.invoke('landing-contact', {
        body: { ...parsed.data, source: 'landing', website },
      });
      if (error) throw error;
      setStatus('success');
      setForm({ name: '', email: '', company: '', message: '' });
    } catch (err: any) {
      setStatus('error');
      setServerError(err?.message || 'Something went wrong. Please try again.');
    }
  };

  return (
    <section id="contact" className="max-w-3xl mx-auto px-5 py-12 scroll-mt-20">
      <div className="text-center mb-8">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Talk to us</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Request a personalised walkthrough or just say hi — we read every message.
        </p>
      </div>

      <div className="rounded-2xl border border-border bg-card/70 backdrop-blur p-5 sm:p-7">
        {/* Tabs */}
        <div className="inline-flex p-0.5 rounded-lg bg-muted/40 border border-border/40 mb-5">
          {(['demo', 'contact'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setType(t)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition ${
                type === t ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t === 'demo' ? 'Request demo' : 'Contact us'}
            </button>
          ))}
        </div>

        {status === 'success' ? (
          <div className="text-center py-8">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-primary/15 mb-3">
              <Check className="w-6 h-6 text-primary" />
            </div>
            <h3 className="font-semibold">Thanks — we got it.</h3>
            <p className="mt-1 text-xs text-muted-foreground">We'll reply within 1 business day.</p>
            <button
              onClick={() => setStatus('idle')}
              className="mt-4 text-xs text-primary underline-offset-4 hover:underline"
            >
              Send another
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3" noValidate>
            {/* Honeypot — hidden from users, bots fill it */}
            <input
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              name="website"
              className="hidden"
              aria-hidden="true"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Name" error={errors.name}>
                <input
                  type="text"
                  value={form.name}
                  onChange={update('name')}
                  maxLength={100}
                  placeholder="Your name"
                  className="w-full px-3 py-2.5 rounded-lg bg-background border border-border focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 text-sm"
                />
              </Field>
              <Field label="Email" error={errors.email}>
                <input
                  type="email"
                  value={form.email}
                  onChange={update('email')}
                  maxLength={255}
                  placeholder="you@example.com"
                  className="w-full px-3 py-2.5 rounded-lg bg-background border border-border focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 text-sm"
                />
              </Field>
            </div>
            <Field label="Company (optional)" error={errors.company}>
              <input
                type="text"
                value={form.company}
                onChange={update('company')}
                maxLength={120}
                placeholder="Acme Capital"
                className="w-full px-3 py-2.5 rounded-lg bg-background border border-border focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 text-sm"
              />
            </Field>
            <Field label={type === 'demo' ? 'What would you like to see?' : 'Message'} error={errors.message}>
              <textarea
                value={form.message}
                onChange={update('message')}
                maxLength={2000}
                rows={4}
                placeholder={type === 'demo' ? 'Tell us about your use case…' : 'How can we help?'}
                className="w-full px-3 py-2.5 rounded-lg bg-background border border-border focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 text-sm resize-none"
              />
            </Field>

            {serverError && (
              <p className="text-xs text-loss" role="alert">{serverError}</p>
            )}

            <div className="flex items-center justify-between gap-3 pt-1">
              <p className="text-[10px] text-muted-foreground">
                By submitting you agree to our <a href="/privacy" className="underline">privacy policy</a>.
              </p>
              <button
                type="submit"
                disabled={status === 'sending'}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-60 shadow-[0_8px_24px_-6px_hsl(var(--primary)/0.6)]"
              >
                {status === 'sending' ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
                {status === 'sending' ? 'Sending…' : type === 'demo' ? 'Request demo' : 'Send message'}
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-[11px] font-semibold text-foreground mb-1">{label}</span>
      {children}
      {error && <span className="block mt-1 text-[11px] text-loss">{error}</span>}
    </label>
  );
}

// -------- Gallery with lightbox --------
function GallerySection() {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <section id="gallery" className="max-w-5xl mx-auto px-5 py-12 scroll-mt-20">
      <div className="text-center mb-8">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">See it in action</h2>
        <p className="mt-2 text-sm text-muted-foreground">A few screens from the mobile app — tap to expand.</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {GALLERY.map((g, i) => (
          <button
            key={g.title}
            onClick={() => setOpen(i)}
            className="group relative rounded-2xl border border-border bg-card/70 backdrop-blur overflow-hidden text-left hover:border-primary/40 hover:-translate-y-0.5 transition-all hover:shadow-[0_12px_32px_-12px_hsl(var(--primary)/0.35)]"
          >
            <div className="aspect-[9/16] overflow-hidden bg-muted/30">
              <img
                src={g.src}
                alt={g.title}
                loading="lazy"
                width={1024}
                height={1024}
                className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-500"
              />
            </div>
            <div className="p-3">
              <h3 className="font-semibold text-sm">{g.title}</h3>
              <p className="mt-0.5 text-[11px] text-muted-foreground leading-relaxed">{g.caption}</p>
            </div>
          </button>
        ))}
      </div>

      {/* Lightbox */}
      {open !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={GALLERY[open].title}
          onClick={() => setOpen(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in"
        >
          <button
            onClick={() => setOpen(null)}
            aria-label="Close"
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white"
          >
            <X className="w-5 h-5" />
          </button>
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-md w-full"
          >
            <img
              src={GALLERY[open].src}
              alt={GALLERY[open].title}
              className="w-full rounded-2xl shadow-2xl"
            />
            <div className="mt-3 text-center text-white">
              <p className="font-semibold">{GALLERY[open].title}</p>
              <p className="mt-1 text-xs text-white/70">{GALLERY[open].caption}</p>
            </div>
            <div className="mt-4 flex items-center justify-center gap-2">
              {GALLERY.map((_, i) => (
                <button
                  key={i}
                  onClick={() => setOpen(i)}
                  className={`w-2 h-2 rounded-full transition ${i === open ? 'bg-primary w-6' : 'bg-white/40'}`}
                  aria-label={`Go to image ${i + 1}`}
                />
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

// -------- Pricing --------
const PLANS = [
  {
    name: 'Free',
    price: '₹0',
    period: 'forever',
    desc: 'Everything you need to learn and practice.',
    features: [
      'Live NSE, US & crypto charts',
      'Paper trading with virtual capital',
      '60+ drawing tools, 20+ indicators',
      'Daily AI Insight credits',
      'Watchlists & price alerts',
    ],
    cta: 'Start free',
    href: '/login',
    highlighted: false,
  },
  {
    name: 'Pro',
    price: '₹299',
    period: '/ month',
    desc: 'More AI, more depth, no ads.',
    features: [
      'Everything in Free',
      'Unlimited AI Insight analyses',
      'Advanced strategy backtesting',
      'Multi‑timeframe technical summaries',
      'Priority support · Ad‑free experience',
    ],
    cta: 'Go Pro',
    href: '/login?plan=pro',
    highlighted: true,
  },
];

const COMPARE = [
  { label: 'Live charts (NSE, US, crypto)', free: true, pro: true },
  { label: 'Paper trading', free: true, pro: true },
  { label: 'Drawing tools & indicators', free: true, pro: true },
  { label: 'AI Insight analyses', free: '5 / day', pro: 'Unlimited' },
  { label: 'Backtesting', free: 'Basic', pro: 'Advanced' },
  { label: 'Ad‑free experience', free: false, pro: true },
  { label: 'Priority support', free: false, pro: true },
];

function PricingSection() {
  return (
    <section id="pricing" className="max-w-4xl mx-auto px-5 py-12 scroll-mt-20">
      <div className="text-center mb-8">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Simple, honest pricing</h2>
        <p className="mt-2 text-sm text-muted-foreground">Start free. Upgrade when you want more.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {PLANS.map((p) => (
          <div
            key={p.name}
            className={`relative rounded-2xl p-6 backdrop-blur transition-all hover:-translate-y-0.5 ${
              p.highlighted
                ? 'border-2 border-primary bg-gradient-to-br from-primary/10 via-card/70 to-accent/10 shadow-[0_16px_48px_-16px_hsl(var(--primary)/0.5)]'
                : 'border border-border bg-card/70'
            }`}
          >
            {p.highlighted && (
              <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full bg-primary text-primary-foreground text-[10px] font-bold tracking-wider">
                MOST POPULAR
              </div>
            )}
            <h3 className="text-lg font-bold">{p.name}</h3>
            <p className="text-xs text-muted-foreground">{p.desc}</p>
            <div className="mt-4 flex items-baseline gap-1">
              <span className="text-3xl font-bold tracking-tight">{p.price}</span>
              <span className="text-xs text-muted-foreground">{p.period}</span>
            </div>
            <ul className="mt-5 space-y-2">
              {p.features.map((f) => (
                <li key={f} className="flex items-start gap-2 text-xs">
                  <Check className="w-3.5 h-3.5 text-primary flex-shrink-0 mt-0.5" />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
            <Link
              to={p.href}
              className={`mt-6 inline-flex items-center justify-center gap-2 w-full px-4 py-2.5 rounded-lg text-sm font-semibold transition ${
                p.highlighted
                  ? 'bg-primary text-primary-foreground hover:opacity-90 shadow-[0_8px_24px_-6px_hsl(var(--primary)/0.6)]'
                  : 'border border-border bg-card hover:bg-accent'
              }`}
            >
              {p.cta} <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        ))}
      </div>

      {/* Comparison */}
      <div className="mt-8 rounded-2xl border border-border bg-card/60 backdrop-blur overflow-hidden">
        <div className="grid grid-cols-3 px-4 py-3 text-[11px] font-bold tracking-wider text-muted-foreground uppercase border-b border-border/60">
          <div>Feature</div>
          <div className="text-center">Free</div>
          <div className="text-center">Pro</div>
        </div>
        {COMPARE.map((row, idx) => (
          <div
            key={row.label}
            className={`grid grid-cols-3 px-4 py-3 text-xs items-center ${
              idx % 2 === 0 ? 'bg-transparent' : 'bg-muted/20'
            }`}
          >
            <div className="text-foreground">{row.label}</div>
            <div className="text-center">{renderCell(row.free)}</div>
            <div className="text-center">{renderCell(row.pro)}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function renderCell(v: boolean | string) {
  if (v === true) return <Check className="w-4 h-4 text-primary inline" />;
  if (v === false) return <X className="w-4 h-4 text-muted-foreground/50 inline" />;
  return <span className="text-foreground font-medium">{v}</span>;
}

// -------- Page --------
export default function LandingPage() {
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
    operatingSystem: 'Android, Web',
    applicationCategory: 'FinanceApplication',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
    description: 'AI‑powered market research and paper trading for Indian and US stocks plus crypto.',
    url: SITE_URL,
  };

  return (
    <div className="relative min-h-screen w-full bg-background text-foreground">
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

      {/* Decorative gradient background */}
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <div className="absolute -top-32 -left-24 w-[480px] h-[480px] rounded-full bg-primary/20 blur-[120px]" />
        <div className="absolute top-40 -right-24 w-[420px] h-[420px] rounded-full bg-accent/20 blur-[120px]" />
        <div className="absolute bottom-0 left-1/3 w-[520px] h-[520px] rounded-full bg-primary/10 blur-[140px]" />
        <div
          className="absolute inset-0 opacity-[0.04] dark:opacity-[0.07]"
          style={{
            backgroundImage:
              'linear-gradient(to right, currentColor 1px, transparent 1px), linear-gradient(to bottom, currentColor 1px, transparent 1px)',
            backgroundSize: '44px 44px',
          }}
        />
      </div>

      {/* Header */}
      <header className="sticky top-0 z-30 flex items-center justify-between px-5 py-3 border-b border-border/30 backdrop-blur-xl bg-background/70">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-primary/15 shadow-[0_0_20px_hsl(var(--primary)/0.25)]">
            <Zap className="w-5 h-5 text-primary" />
          </div>
          <span className="text-lg font-bold tracking-tight">AlgoInsight</span>
        </div>
        <div className="flex items-center gap-2">
          <nav className="hidden md:flex items-center gap-1 text-xs font-medium text-muted-foreground mr-2">
            <a href="#gallery" className="px-2.5 py-1.5 rounded hover:text-foreground">Gallery</a>
            <a href="#pricing" className="px-2.5 py-1.5 rounded hover:text-foreground">Pricing</a>
            <a href="#faq" className="px-2.5 py-1.5 rounded hover:text-foreground">FAQ</a>
            <a href="#contact" className="px-2.5 py-1.5 rounded hover:text-foreground">Contact</a>
          </nav>
          <ThemeSwitcher />
          <Link
            to="/login"
            className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 transition-opacity shadow-[0_4px_20px_-4px_hsl(var(--primary)/0.5)]"
          >
            Sign In
          </Link>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="max-w-3xl mx-auto px-5 pt-14 pb-12 text-center">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-primary/30 bg-primary/10 text-primary text-[11px] font-semibold mb-5">
            <Sparkles className="w-3 h-3" />
            AI Market Intelligence · Paper Trading
          </div>
          <h1 className="text-4xl sm:text-5xl font-bold tracking-tight leading-[1.1]">
            <span className="bg-gradient-to-br from-foreground to-foreground/70 bg-clip-text text-transparent">
              Trade smarter with
            </span>
            <br />
            <span className="bg-gradient-to-r from-primary via-primary to-accent bg-clip-text text-transparent">
              AI‑powered insights
            </span>
          </h1>
          <p className="mt-5 text-muted-foreground text-base leading-relaxed max-w-2xl mx-auto">
            A research and education dashboard for Indian and US stocks plus crypto. Practice
            strategies with virtual capital, study live charts, and explore AI‑generated
            market observations — all without risking real money.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/login"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 transition-opacity shadow-[0_8px_24px_-6px_hsl(var(--primary)/0.6)]"
            >
              Get Started Free <ArrowRight className="w-4 h-4" />
            </Link>
            <a
              href="https://play.google.com/store/apps/details?id=com.algo.insight"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-foreground text-background text-sm font-semibold hover:opacity-90 transition-opacity"
              aria-label="Get Algo Insight on Google Play"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor" aria-hidden="true">
                <path d="M3.6 1.7a1.5 1.5 0 0 0-.6 1.2v18.2c0 .5.2.9.6 1.2l10.5-10.3L3.6 1.7zm11.7 11.5 2.7 2.7-12.2 6.9 9.5-9.6zm5.1-3.3-3.2-1.8-2.9 2.9 2.9 2.9 3.2-1.8c1.1-.6 1.1-2.6 0-3.2zM5.1 1.1l12.2 6.9-2.7 2.7L5.1 1.1z" />
              </svg>
              Get it on Play Store
            </a>
            <a
              href="#contact"
              className="px-5 py-2.5 rounded-lg border border-border bg-card/50 backdrop-blur text-sm font-medium hover:bg-accent transition-colors"
            >
              Request demo
            </a>
          </div>
          <p className="mt-5 text-[11px] text-muted-foreground">
            Paper trading only · Not financial advice · No real money involved
          </p>

          <div className="mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1"><Check className="w-3 h-3 text-primary" /> No card required</span>
            <span className="inline-flex items-center gap-1"><Check className="w-3 h-3 text-primary" /> NSE & US markets</span>
            <span className="inline-flex items-center gap-1"><Check className="w-3 h-3 text-primary" /> Binance crypto pairs</span>
            <span className="inline-flex items-center gap-1"><Check className="w-3 h-3 text-primary" /> INR auto‑conversion</span>
          </div>
        </section>

        {/* Stats */}
        <section className="max-w-4xl mx-auto px-5 py-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { v: '5K+', l: 'Tickers tracked' },
              { v: '60+', l: 'Drawing tools' },
              { v: '20+', l: 'Indicators' },
              { v: '24/7', l: 'Crypto coverage' },
            ].map(({ v, l }) => (
              <div key={l} className="p-4 rounded-xl border border-border bg-card/60 backdrop-blur text-center">
                <div className="text-2xl font-bold bg-gradient-to-br from-primary to-accent bg-clip-text text-transparent">{v}</div>
                <div className="mt-1 text-[11px] text-muted-foreground">{l}</div>
              </div>
            ))}
          </div>
        </section>

        {/* Gallery */}
        <GallerySection />

        {/* Features */}
        <section className="max-w-4xl mx-auto px-5 py-10">
          <div className="text-center mb-8">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Everything you need to learn the market</h2>
            <p className="mt-2 text-sm text-muted-foreground">Built for curious traders, students and analysts.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[
              { icon: Activity, title: 'Live Stock Charts', desc: 'Real‑time NSE & US data with 60+ drawing tools and indicators.' },
              { icon: Bitcoin, title: 'Crypto Tracking', desc: 'Live Binance pricing for top pairs with INR conversion built in.' },
              { icon: BarChart3, title: 'Paper Portfolio', desc: 'Simulate trades, track P&L, and learn risk management safely.' },
              { icon: FlaskConical, title: 'Strategy Backtesting', desc: 'Test ideas on historical data before applying them live.' },
              { icon: Brain, title: 'AI Insights', desc: 'Observational, non‑advisory AI commentary on patterns and trends.' },
              { icon: ShieldCheck, title: 'Privacy First', desc: 'No real financial accounts. No brokerage credentials. Ever.' },
            ].map(({ icon: Icon, title, desc }) => (
              <div
                key={title}
                className="group relative p-4 rounded-xl border border-border bg-card/70 backdrop-blur hover:border-primary/40 hover:bg-card transition-all hover:-translate-y-0.5 hover:shadow-[0_12px_32px_-12px_hsl(var(--primary)/0.35)]"
              >
                <div className="flex items-center gap-2 mb-2">
                  <div className="p-1.5 rounded-lg bg-primary/10 group-hover:bg-primary/20 transition-colors">
                    <Icon className="w-4 h-4 text-primary" />
                  </div>
                  <h3 className="font-semibold text-sm">{title}</h3>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section className="max-w-4xl mx-auto px-5 py-10">
          <div className="text-center mb-8">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">How it works</h2>
            <p className="mt-2 text-sm text-muted-foreground">Three steps from sign‑up to your first simulated trade.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[
              { n: '01', icon: Wallet, title: 'Create an account', desc: 'Get a virtual capital balance instantly. No payment required.' },
              { n: '02', icon: LineChart, title: 'Explore the market', desc: 'Scan charts, indicators and AI observations across stocks & crypto.' },
              { n: '03', icon: Target, title: 'Simulate a trade', desc: 'Place LONG or SHORT positions and learn how P&L moves in real time.' },
            ].map(({ n, icon: Icon, title, desc }) => (
              <div key={n} className="relative p-5 rounded-2xl border border-border bg-card/70 backdrop-blur">
                <div className="absolute -top-3 left-5 px-2 py-0.5 rounded-full bg-primary text-primary-foreground text-[10px] font-bold tracking-wider">
                  STEP {n}
                </div>
                <Icon className="w-5 h-5 text-primary mb-2" />
                <h3 className="font-semibold text-sm">{title}</h3>
                <p className="mt-1 text-xs text-muted-foreground leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Highlights */}
        <section className="max-w-4xl mx-auto px-5 py-10">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="relative p-6 rounded-2xl border border-border bg-gradient-to-br from-card/80 to-card/40 backdrop-blur overflow-hidden">
              <div className="absolute -top-10 -right-10 w-40 h-40 rounded-full bg-primary/20 blur-3xl" />
              <Trophy className="w-6 h-6 text-primary mb-3" />
              <h3 className="font-bold text-base">Level up while you learn</h3>
              <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                Earn XP, unlock 100 levels and 20 achievements as you complete daily missions and refine your strategy.
              </p>
            </div>
            <div className="relative p-6 rounded-2xl border border-border bg-gradient-to-br from-card/80 to-card/40 backdrop-blur overflow-hidden">
              <div className="absolute -bottom-10 -left-10 w-40 h-40 rounded-full bg-accent/20 blur-3xl" />
              <Bell className="w-6 h-6 text-primary mb-3" />
              <h3 className="font-bold text-base">Smart price alerts</h3>
              <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                Set above/below thresholds on any asset. Get notified the moment your level prints.
              </p>
            </div>
            <div className="relative p-6 rounded-2xl border border-border bg-gradient-to-br from-card/80 to-card/40 backdrop-blur overflow-hidden">
              <BookOpen className="w-6 h-6 text-primary mb-3" />
              <h3 className="font-bold text-base">Built‑in education</h3>
              <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                Progressive tooltips, an "Explain Chart" button, and a guided onboarding tour for first‑time users.
              </p>
            </div>
            <div className="relative p-6 rounded-2xl border border-border bg-gradient-to-br from-card/80 to-card/40 backdrop-blur overflow-hidden">
              <TrendingUp className="w-6 h-6 text-primary mb-3" />
              <h3 className="font-bold text-base">Market movers, live</h3>
              <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                Top gainers, losers and most active across India, US and crypto — refreshed every few minutes.
              </p>
            </div>
          </div>
        </section>

        {/* Pricing */}
        <PricingSection />

        {/* Testimonials */}
        <section className="max-w-4xl mx-auto px-5 py-10">
          <div className="text-center mb-8">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Loved by learners</h2>
            <p className="mt-2 text-sm text-muted-foreground">Real feedback from the AlgoInsight community.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[
              { name: 'Rohan S.', role: 'Beginner trader', quote: 'Finally a place to practice strategies without burning real money. The AI commentary is genuinely insightful.' },
              { name: 'Priya M.', role: 'Finance student', quote: 'Cleanest charts I have used on mobile. The backtesting feature is criminally underrated.' },
              { name: 'Arjun K.', role: 'Crypto enthusiast', quote: 'INR conversion on Binance pairs is a small detail that makes a huge difference day‑to‑day.' },
            ].map((t) => (
              <div key={t.name} className="p-5 rounded-2xl border border-border bg-card/70 backdrop-blur">
                <div className="flex items-center gap-0.5 mb-2">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star key={i} className="w-3.5 h-3.5 fill-warning text-warning" />
                  ))}
                </div>
                <p className="text-xs text-foreground/90 leading-relaxed">"{t.quote}"</p>
                <div className="mt-3 text-[11px] text-muted-foreground">
                  <span className="font-semibold text-foreground">{t.name}</span> · {t.role}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="max-w-3xl mx-auto px-5 py-12 scroll-mt-20">
          <div className="text-center mb-8">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Frequently asked</h2>
          </div>
          <div className="space-y-3">
            {FAQS.map(({ q, a }) => (
              <details key={q} className="group rounded-xl border border-border bg-card/70 backdrop-blur overflow-hidden">
                <summary className="cursor-pointer list-none flex items-center justify-between gap-3 px-4 py-3 text-sm font-semibold">
                  {q}
                  <ArrowRight className="w-4 h-4 text-muted-foreground transition-transform group-open:rotate-90" />
                </summary>
                <div className="px-4 pb-4 text-xs text-muted-foreground leading-relaxed">{a}</div>
              </details>
            ))}
          </div>
        </section>

        {/* Contact */}
        <ContactSection />

        {/* CTA */}
        <section className="max-w-4xl mx-auto px-5 py-12">
          <div className="relative overflow-hidden rounded-3xl border border-primary/30 bg-gradient-to-br from-primary/15 via-card/60 to-accent/15 p-8 sm:p-10 text-center">
            <div className="absolute -top-16 -left-16 w-56 h-56 rounded-full bg-primary/30 blur-3xl" />
            <div className="absolute -bottom-16 -right-16 w-56 h-56 rounded-full bg-accent/30 blur-3xl" />
            <div className="relative">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                Ready to think like an algorithm?
              </h2>
              <p className="mt-2 text-sm text-muted-foreground max-w-xl mx-auto">
                Sign up in seconds and place your first simulated trade today.
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <Link
                  to="/login"
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 transition-opacity shadow-[0_8px_24px_-6px_hsl(var(--primary)/0.6)]"
                >
                  Create free account <ArrowRight className="w-4 h-4" />
                </Link>
                <a
                  href="https://play.google.com/store/apps/details?id=com.algo.insight"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-6 py-3 rounded-lg border border-border bg-card/60 backdrop-blur text-sm font-medium hover:bg-accent transition-colors"
                >
                  Download Android app
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border/40 backdrop-blur-sm">
        <div className="max-w-5xl mx-auto px-5 py-10">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-8">
            <div className="col-span-2">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-primary/15">
                  <Zap className="w-5 h-5 text-primary" />
                </div>
                <span className="text-lg font-bold tracking-tight">AlgoInsight</span>
              </div>
              <p className="mt-3 text-xs text-muted-foreground leading-relaxed max-w-sm">
                AI‑powered market research and paper trading for Indian and US stocks plus crypto.
                Educational only — not investment advice.
              </p>
              <div className="mt-4 flex items-center gap-2">
                <a href="https://twitter.com" target="_blank" rel="noopener noreferrer" aria-label="Twitter"
                   className="p-2 rounded-full border border-border bg-card/60 hover:bg-accent text-muted-foreground hover:text-foreground transition">
                  <Twitter className="w-3.5 h-3.5" />
                </a>
                <a href="https://github.com" target="_blank" rel="noopener noreferrer" aria-label="GitHub"
                   className="p-2 rounded-full border border-border bg-card/60 hover:bg-accent text-muted-foreground hover:text-foreground transition">
                  <Github className="w-3.5 h-3.5" />
                </a>
                <a href="mailto:hello@algoinsight.in" aria-label="Email"
                   className="p-2 rounded-full border border-border bg-card/60 hover:bg-accent text-muted-foreground hover:text-foreground transition">
                  <Mail className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            <div>
              <h4 className="text-[11px] font-bold tracking-wider text-foreground uppercase">Product</h4>
              <ul className="mt-3 space-y-2 text-xs text-muted-foreground">
                <li><a href="#gallery" className="hover:text-primary">Gallery</a></li>
                <li><a href="#pricing" className="hover:text-primary">Pricing</a></li>
                <li><a href="#contact" className="hover:text-primary">Contact</a></li>
                <li><a href="https://play.google.com/store/apps/details?id=com.algo.insight" target="_blank" rel="noopener noreferrer" className="hover:text-primary">Android app</a></li>
              </ul>
            </div>

            <div>
              <h4 className="text-[11px] font-bold tracking-wider text-foreground uppercase">Legal</h4>
              <ul className="mt-3 space-y-2 text-xs text-muted-foreground">
                <li><a href="/privacy" className="hover:text-primary">Privacy Policy</a></li>
                <li><a href="/terms" className="hover:text-primary">Terms of Service</a></li>
                <li><a href="/disclaimer" className="hover:text-primary">Disclaimer</a></li>
              </ul>
            </div>
          </div>

          <div className="mt-10 pt-6 border-t border-border/40 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-muted-foreground">
            <p>© {new Date().getFullYear()} AlgoInsight. All rights reserved.</p>
            <p>Paper trading only · Not financial advice · No real money involved</p>
          </div>
        </div>
      </footer>
    </div>
  );
}

import { useState, useEffect, useRef } from 'react';
import {
  X, ChevronRight, ChevronLeft, Sparkles, Search, Star, Wallet,
  Brain, Trophy, LineChart, FlaskConical, Bitcoin, Zap, Rocket,
} from 'lucide-react';

type Slide = {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  tagline: string;
  body: string;
  bullets: string[];
  gradient: string; // tailwind from-* via-* to-*
  accent: string;   // tailwind text-* for icon
};

const SLIDES: Slide[] = [
  {
    icon: Rocket,
    title: 'Welcome to Algo Insight',
    tagline: 'Your AI-powered trading playground',
    body: 'Practice trading Indian & US stocks plus crypto with real market data — risk-free, with ₹10,00,000 virtual cash.',
    bullets: ['100% paper trading', 'Live market prices', 'Built for India 🇮🇳'],
    gradient: 'from-violet-500/30 via-fuchsia-500/20 to-blue-500/30',
    accent: 'text-violet-300',
  },
  {
    icon: Search,
    title: 'Discover Markets',
    tagline: 'Search anything, explore everything',
    body: 'Search 5,000+ Indian stocks, US stocks, and 100+ crypto pairs. Tap any result for charts, fundamentals, AI insight & one-tap simulate.',
    bullets: ['NSE + NASDAQ + Binance', 'Top gainers, losers & movers', 'Personalized recommendations'],
    gradient: 'from-blue-500/30 via-cyan-500/20 to-teal-500/30',
    accent: 'text-cyan-300',
  },
  {
    icon: Brain,
    title: 'AI Insight & Credits',
    tagline: 'Gemini-powered analysis on demand',
    body: 'Get instant AI breakdowns of any chart — sentiment, key levels, risk, and confidence score. Each insight uses credits.',
    bullets: ['5 free daily credits', 'Earn more via streaks & rewards', 'Top up or upgrade for unlimited'],
    gradient: 'from-amber-500/30 via-orange-500/20 to-rose-500/30',
    accent: 'text-amber-300',
  },
  {
    icon: LineChart,
    title: 'Pro Charts & Drawing Tools',
    tagline: 'TradingView-grade charting, mobile-first',
    body: '63 drawing tools, 20+ indicators (RSI, MACD, EMA…), magnet snapping, multi-timeframe and immersive fullscreen mode.',
    bullets: ['Trendlines, Fibs, channels', 'Save & pin your favorite tools', 'Landscape fullscreen for depth'],
    gradient: 'from-emerald-500/30 via-green-500/20 to-lime-500/30',
    accent: 'text-emerald-300',
  },
  {
    icon: FlaskConical,
    title: 'Backtest & Strategy Builder',
    tagline: 'Test ideas before risking capital',
    body: 'Build EMA / RSI / MACD strategies and replay them on years of historical data. See win rate, drawdown and equity curve.',
    bullets: ['Drag-to-build strategies', 'Multi-year historical replay', 'Compare against buy & hold'],
    gradient: 'from-indigo-500/30 via-purple-500/20 to-pink-500/30',
    accent: 'text-indigo-300',
  },
  {
    icon: Wallet,
    title: 'Portfolio & Holdings',
    tagline: 'Track every paper trade live',
    body: 'See live P&L, reserved margin for shorts, position breakdowns and SIP plans — all converted to ₹ INR automatically.',
    bullets: ['Long & Short positions', 'Stop-loss / Take-profit', 'Auto INR conversion'],
    gradient: 'from-sky-500/30 via-blue-500/20 to-indigo-500/30',
    accent: 'text-sky-300',
  },
  {
    icon: Bitcoin,
    title: 'Crypto Trading',
    tagline: 'Binance live, 24/7',
    body: 'Trade BTC, ETH and 100+ pairs with real-time WebSocket prices. Same simulation engine, in INR.',
    bullets: ['Live Binance prices', 'Top movers & favorites', 'Crypto SIPs supported'],
    gradient: 'from-yellow-500/30 via-amber-500/20 to-orange-500/30',
    accent: 'text-yellow-300',
  },
  {
    icon: Trophy,
    title: 'Achievements & XP',
    tagline: 'Level up as you trade',
    body: '100 levels, 20 achievements, daily missions and reward streaks. Earn XP every time you simulate, learn or win.',
    bullets: ['Daily login streaks', 'Unlock badges', 'Climb 100 trader levels'],
    gradient: 'from-rose-500/30 via-pink-500/20 to-fuchsia-500/30',
    accent: 'text-rose-300',
  },
  {
    icon: Sparkles,
    title: "You're all set!",
    tagline: 'Start exploring — it\'s all unlocked',
    body: 'Tap around freely. Your tour ends here, but every screen has tooltips and the AlgoBot is one tap away whenever you need help.',
    bullets: ['Pull-to-refresh anywhere', 'Long-press for shortcuts', 'AlgoBot assistant in TopBar'],
    gradient: 'from-primary/40 via-violet-500/30 to-fuchsia-500/30',
    accent: 'text-primary',
  },
];

export default function GuidedTour() {
  const [active, setActive] = useState(false);
  const [step, setStep] = useState(0);
  const [exiting, setExiting] = useState(false);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    const seen = localStorage.getItem('tour_completed_v2');
    if (!seen) {
      const t = setTimeout(() => setActive(true), 1200);
      return () => clearTimeout(t);
    }
  }, []);

  const finish = () => {
    localStorage.setItem('tour_completed_v2', 'true');
    setExiting(true);
    setTimeout(() => setActive(false), 220);
  };

  const next = () => (step < SLIDES.length - 1 ? setStep(step + 1) : finish());
  const prev = () => step > 0 && setStep(step - 1);
  const jumpTo = (i: number) => setStep(i);

  if (!active) return null;
  const s = SLIDES[step];
  const Icon = s.icon;
  const progress = ((step + 1) / SLIDES.length) * 100;

  const onTouchStart = (e: React.TouchEvent) => { touchStartX.current = e.touches[0].clientX; };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current == null) return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    if (dx < -50) next();
    else if (dx > 50) prev();
    touchStartX.current = null;
  };

  return (
    <div
      className={`fixed inset-0 z-[10000] flex items-center justify-center px-4 ${exiting ? 'animate-fade-out' : 'animate-fade-in'}`}
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      {/* Backdrop with animated gradient blobs */}
      <div className="absolute inset-0 bg-background/85 backdrop-blur-2xl" onClick={finish} />
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className={`absolute -top-32 -left-20 w-[420px] h-[420px] rounded-full bg-gradient-to-br ${s.gradient} blur-3xl opacity-60 transition-all duration-700`} />
        <div className={`absolute -bottom-40 -right-24 w-[460px] h-[460px] rounded-full bg-gradient-to-tr ${s.gradient} blur-3xl opacity-50 transition-all duration-700`} />
      </div>

      {/* Card */}
      <div
        key={step}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        className="relative w-full max-w-md rounded-3xl border border-white/10 bg-card/70 backdrop-blur-2xl shadow-[0_30px_120px_-20px_rgba(0,0,0,0.6)] overflow-hidden animate-scale-in"
      >
        {/* Top progress bar */}
        <div className="h-1 w-full bg-white/5">
          <div
            className="h-full bg-gradient-to-r from-primary via-fuchsia-400 to-violet-400 transition-all duration-500 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>

        {/* Close */}
        <button
          onClick={finish}
          aria-label="Skip tour"
          className="absolute top-3 right-3 z-10 grid place-items-center w-11 h-11 rounded-full bg-white/5 hover:bg-white/10 active:scale-90 transition"
        >
          <X className="w-5 h-5 text-foreground/80" />
        </button>

        {/* Hero icon */}
        <div className="px-6 pt-8 pb-2 flex flex-col items-center text-center">
          <div className={`relative mb-5 grid place-items-center w-24 h-24 rounded-3xl bg-gradient-to-br ${s.gradient} border border-white/10`}>
            <div className="absolute inset-0 rounded-3xl bg-white/5 backdrop-blur-sm" />
            <Icon className={`relative w-12 h-12 ${s.accent} drop-shadow-[0_4px_18px_rgba(255,255,255,0.25)]`} />
            <div className="pointer-events-none absolute -inset-3 rounded-[28px] border border-white/5 animate-pulse" />
          </div>

          <div className="inline-flex items-center gap-1 mb-2 px-3 py-1 rounded-full bg-white/5 border border-white/10">
            <Zap className="w-3 h-3 text-primary" />
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-foreground/70">
              Step {step + 1} of {SLIDES.length}
            </span>
          </div>

          <h2 className="text-[22px] font-bold leading-tight bg-gradient-to-r from-foreground to-foreground/70 bg-clip-text text-transparent">
            {s.title}
          </h2>
          <p className={`mt-1 text-[12px] font-semibold ${s.accent}`}>{s.tagline}</p>
        </div>

        {/* Body */}
        <div className="px-6 pb-2">
          <p className="text-[13px] leading-relaxed text-foreground/75 text-center">{s.body}</p>

          <ul className="mt-5 space-y-2">
            {s.bullets.map((b, i) => (
              <li
                key={b}
                className="flex items-center gap-3 rounded-xl px-3 py-2.5 bg-white/[0.03] border border-white/[0.06] animate-fade-in"
                style={{ animationDelay: `${80 + i * 70}ms`, animationFillMode: 'backwards' }}
              >
                <span className={`grid place-items-center w-6 h-6 rounded-lg bg-gradient-to-br ${s.gradient} border border-white/10`}>
                  <span className={`w-1.5 h-1.5 rounded-full bg-current ${s.accent}`} />
                </span>
                <span className="text-[12px] text-foreground/85 font-medium">{b}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Dots */}
        <div className="flex justify-center gap-1.5 px-6 pt-4">
          {SLIDES.map((_, i) => (
            <button
              key={i}
              onClick={() => jumpTo(i)}
              aria-label={`Go to step ${i + 1}`}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                i === step ? 'w-6 bg-primary' : i < step ? 'w-1.5 bg-primary/50' : 'w-1.5 bg-white/15'
              }`}
            />
          ))}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 mt-2 flex items-center justify-between gap-2">
          <button
            onClick={prev}
            disabled={step === 0}
            className="flex items-center gap-1 h-11 px-4 rounded-xl text-[12px] font-semibold text-foreground/70 disabled:opacity-30 hover:bg-white/5 active:scale-95 transition"
          >
            <ChevronLeft className="w-4 h-4" /> Back
          </button>

          <button
            onClick={finish}
            className="text-[11px] text-muted-foreground/70 hover:text-foreground/80 transition px-2 py-1"
          >
            Skip tour
          </button>

          <button
            onClick={next}
            className="flex items-center gap-1.5 h-11 px-5 rounded-xl text-[12px] font-bold text-primary-foreground bg-gradient-to-r from-primary to-violet-500 shadow-lg shadow-primary/25 active:scale-95 transition"
          >
            {step === SLIDES.length - 1 ? "Let's go" : 'Next'}
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

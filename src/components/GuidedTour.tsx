import { useState, useEffect } from 'react';
import { X, ChevronRight, Search, TrendingUp, LineChart, Sparkles, Rocket } from 'lucide-react';

type Slide = {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  body: string;
};

const SLIDES: Slide[] = [
  {
    icon: Rocket,
    title: 'Welcome to Algo Insight',
    body: 'Practice trading Indian & US stocks and crypto risk-free with ₹10,00,000 in virtual cash.',
  },
  {
    icon: Search,
    title: 'Discover Markets',
    body: 'Search any stock or crypto, browse top movers, and tap a result to see live charts.',
  },
  {
    icon: TrendingUp,
    title: 'Simulate Trades',
    body: 'Open LONG or SHORT positions with stop-loss & take-profit. P&L updates live in INR.',
  },
  {
    icon: LineChart,
    title: 'Charts & AI Insight',
    body: 'Use pro drawing tools and indicators. Tap "AI Insight" for an instant Gemini-powered breakdown.',
  },
  {
    icon: Sparkles,
    title: "You're all set",
    body: 'Explore freely — every screen has tooltips and AlgoBot is one tap away in the top bar.',
  },
];

export default function GuidedTour() {
  const [active, setActive] = useState(false);
  const [step, setStep] = useState(0);

  useEffect(() => {
    const seen = localStorage.getItem('tour_completed_v2');
    if (!seen) {
      const t = setTimeout(() => setActive(true), 1200);
      return () => clearTimeout(t);
    }
  }, []);

  const finish = () => {
    localStorage.setItem('tour_completed_v2', 'true');
    setActive(false);
  };

  const next = () => (step < SLIDES.length - 1 ? setStep(step + 1) : finish());

  if (!active) return null;
  const s = SLIDES[step];
  const Icon = s.icon;

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center px-4 animate-fade-in"
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="absolute inset-0 bg-background/85 backdrop-blur-xl" onClick={finish} />

      <div className="relative w-full max-w-sm rounded-2xl border border-white/10 bg-card/80 backdrop-blur-2xl shadow-2xl overflow-hidden animate-scale-in">
        <button
          onClick={finish}
          aria-label="Skip tour"
          className="absolute top-3 right-3 z-10 grid place-items-center w-11 h-11 rounded-full bg-white/5 hover:bg-white/10 active:scale-90 transition"
        >
          <X className="w-5 h-5 text-foreground/80" />
        </button>

        <div className="px-6 pt-10 pb-4 flex flex-col items-center text-center">
          <div className="mb-5 grid place-items-center w-20 h-20 rounded-2xl bg-primary/15 border border-primary/30">
            <Icon className="w-10 h-10 text-primary" />
          </div>
          <h2 className="text-xl font-bold text-foreground">{s.title}</h2>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
        </div>

        <div className="flex justify-center gap-1.5 px-6 pt-2">
          {SLIDES.map((_, i) => (
            <span
              key={i}
              className={`h-1.5 rounded-full transition-all ${
                i === step ? 'w-6 bg-primary' : 'w-1.5 bg-white/15'
              }`}
            />
          ))}
        </div>

        <div className="px-5 py-4 mt-2 flex items-center justify-between">
          <button
            onClick={finish}
            className="text-xs text-muted-foreground hover:text-foreground transition px-2 py-2"
          >
            Skip
          </button>
          <button
            onClick={next}
            className="flex items-center gap-1.5 h-11 px-5 rounded-xl text-sm font-semibold text-primary-foreground bg-primary hover:bg-primary/90 active:scale-95 transition"
          >
            {step === SLIDES.length - 1 ? "Let's go" : 'Next'}
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

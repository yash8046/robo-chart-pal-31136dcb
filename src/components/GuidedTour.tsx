import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X, ChevronRight, ChevronLeft } from 'lucide-react';

type Step = {
  selector: string;
  title: string;
  body: string;
  placement?: 'top' | 'bottom' | 'auto';
};

const STEPS: Step[] = [
  {
    selector: '[data-tour="search"]',
    title: 'Search any market',
    body: 'Type a stock or crypto name to instantly see its chart, price, and AI insight.',
    placement: 'bottom',
  },
  {
    selector: '[data-tour="home-tabs"]',
    title: 'Switch what you see',
    body: 'Toggle between Top Movers, your Watchlist and Holdings right from here.',
    placement: 'bottom',
  },
  {
    selector: '[data-tour="watchlist"]',
    title: 'Tap a stock to trade',
    body: 'Open any stock to see its chart and place a LONG (buy) or SHORT (sell) paper trade.',
    placement: 'top',
  },
  {
    selector: '[data-tour="credits"]',
    title: 'AI Insight Credits',
    body: 'Use credits for AI breakdowns. You get free daily credits — top up anytime.',
    placement: 'bottom',
  },
  {
    selector: '[data-tour="bottom-nav"]',
    title: 'Explore the app',
    body: 'Jump between Home, Charts, Crypto, Portfolio and more. You\'re all set!',
    placement: 'top',
  },
];

const PADDING = 8;

export default function GuidedTour() {
  const [active, setActive] = useState(false);
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (localStorage.getItem('tour_completed_v3')) return;
    const t = setTimeout(() => setActive(true), 1200);
    return () => clearTimeout(t);
  }, []);

  // Find target & compute rect; retry briefly if not yet mounted
  useLayoutEffect(() => {
    if (!active) return;
    let cancelled = false;
    let tries = 0;

    const measure = () => {
      const el = document.querySelector<HTMLElement>(STEPS[step].selector);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
        // wait a tick for scroll
        requestAnimationFrame(() => {
          if (!cancelled) setRect(el.getBoundingClientRect());
        });
      } else if (tries++ < 20) {
        setTimeout(measure, 150);
      } else {
        // skip missing step
        if (step < STEPS.length - 1) setStep(step + 1);
        else finish();
      }
    };
    measure();

    const onResize = () => {
      const el = document.querySelector<HTMLElement>(STEPS[step].selector);
      if (el) setRect(el.getBoundingClientRect());
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, true);
    return () => {
      cancelled = true;
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onResize, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, step]);

  const finish = () => {
    localStorage.setItem('tour_completed_v3', 'true');
    setActive(false);
  };
  const next = () => (step < STEPS.length - 1 ? setStep(step + 1) : finish());
  const prev = () => step > 0 && setStep(step - 1);

  if (!active) return null;

  const s = STEPS[step];
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  // Spotlight rectangle (with padding), clamped to viewport
  const r = rect
    ? {
        top: Math.max(8, rect.top - PADDING),
        left: Math.max(8, rect.left - PADDING),
        width: Math.min(vw - 16, rect.width + PADDING * 2),
        height: Math.min(vh - 16, rect.height + PADDING * 2),
      }
    : null;

  // Tooltip position
  let tipStyle: React.CSSProperties = { left: 16, right: 16, bottom: 24 };
  if (r) {
    const tipW = Math.min(360, vw - 32);
    const tipH = 200;
    const placement =
      s.placement === 'auto' || !s.placement
        ? r.top + r.height / 2 < vh / 2
          ? 'bottom'
          : 'top'
        : s.placement;

    let top: number;
    if (placement === 'bottom' && r.top + r.height + 16 + tipH < vh - 16) {
      top = r.top + r.height + 12;
    } else if (placement === 'top' && r.top - tipH - 16 > 16) {
      top = r.top - tipH - 12;
    } else {
      // fallback: opposite or pinned to bottom
      top = r.top + r.height + 12 + tipH < vh - 16 ? r.top + r.height + 12 : Math.max(16, r.top - tipH - 12);
    }

    let left = r.left + r.width / 2 - tipW / 2;
    left = Math.max(12, Math.min(left, vw - tipW - 12));
    tipStyle = { top, left, width: tipW };
  }

  return (
    <div className="fixed inset-0 z-[10000] animate-fade-in" style={{ pointerEvents: 'none' }}>
      {/* SVG mask cutout overlay */}
      <svg
        className="absolute inset-0 w-full h-full"
        style={{ pointerEvents: 'auto' }}
        onClick={finish}
      >
        <defs>
          <mask id="tour-mask">
            <rect width="100%" height="100%" fill="white" />
            {r && (
              <rect
                x={r.left}
                y={r.top}
                width={r.width}
                height={r.height}
                rx={14}
                ry={14}
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          width="100%"
          height="100%"
          fill="hsl(var(--background) / 0.82)"
          mask="url(#tour-mask)"
          style={{ backdropFilter: 'blur(2px)' }}
        />
        {r && (
          <rect
            x={r.left}
            y={r.top}
            width={r.width}
            height={r.height}
            rx={14}
            ry={14}
            fill="none"
            stroke="hsl(var(--primary))"
            strokeWidth={2}
            className="animate-pulse"
            style={{ filter: 'drop-shadow(0 0 12px hsl(var(--primary) / 0.6))' }}
          />
        )}
      </svg>

      {/* Tooltip card */}
      <div
        ref={tipRef}
        className="absolute rounded-2xl border border-white/10 bg-card/95 backdrop-blur-xl shadow-2xl p-4 animate-scale-in"
        style={{ ...tipStyle, pointerEvents: 'auto' }}
      >
        <button
          onClick={finish}
          aria-label="Skip tour"
          className="absolute top-2 right-2 grid place-items-center w-9 h-9 rounded-full hover:bg-white/10 active:scale-90 transition"
        >
          <X className="w-4 h-4 text-foreground/70" />
        </button>

        <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-primary mb-1">
          Step {step + 1} of {STEPS.length}
        </div>
        <h3 className="text-base font-bold text-foreground pr-8">{s.title}</h3>
        <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{s.body}</p>

        {/* progress dots */}
        <div className="flex gap-1.5 mt-3">
          {STEPS.map((_, i) => (
            <span
              key={i}
              className={`h-1.5 rounded-full transition-all ${
                i === step ? 'w-6 bg-primary' : 'w-1.5 bg-white/15'
              }`}
            />
          ))}
        </div>

        <div className="flex items-center justify-between mt-3">
          <button
            onClick={prev}
            disabled={step === 0}
            className="flex items-center gap-1 h-10 px-3 rounded-lg text-xs font-semibold text-foreground/70 disabled:opacity-30 hover:bg-white/5 active:scale-95 transition"
          >
            <ChevronLeft className="w-4 h-4" /> Back
          </button>
          <button
            onClick={finish}
            className="text-[11px] text-muted-foreground hover:text-foreground transition px-2 py-1"
          >
            Skip
          </button>
          <button
            onClick={next}
            className="flex items-center gap-1.5 h-10 px-4 rounded-lg text-xs font-bold text-primary-foreground bg-primary hover:bg-primary/90 active:scale-95 transition"
          >
            {step === STEPS.length - 1 ? 'Finish' : 'Next'}
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

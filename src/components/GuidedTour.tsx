import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X, ChevronRight, ChevronLeft } from 'lucide-react';
import { isGuestMode, subscribeGuestMode } from '@/lib/guestMode';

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
    body: 'Type a stock or crypto name to instantly see its chart, live price and AI Insight.',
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
    body: 'Open any stock to see its chart and place a Buy or Sell paper trade — no real money.',
    placement: 'auto',
  },
  {
    selector: '[data-tour="watchlist"]',
    title: 'Get an AI Insight',
    body: 'Inside any stock or crypto page, tap the "AI Insight" tab. Our AI reads the chart, indicators and patterns, then gives you a bullish / bearish / neutral bias with reasoning. Each insight costs 1 credit.',
    placement: 'auto',
  },
  {
    selector: '[data-tour="credits"]',
    title: 'Where credits come from',
    body: 'Tap this Zap chip anytime to open the Credits page. You get free daily credits, earn more from daily missions and achievements, watch a quick rewarded ad, or buy a top-up pack — pricing is shown in your local currency.',
    placement: 'bottom',
  },
  {
    selector: '[data-tour="bottom-nav"]',
    title: 'Explore the app',
    body: 'Jump between Home, Charts, Crypto, Portfolio and more. Sign in anytime from the profile icon to save your progress. You\'re all set!',
    placement: 'top',
  },
];

const PADDING = 8;
const TIP_ESTIMATED_H = 220;
const TIP_W = 340;
const TOUR_KEY = 'tour_completed_v4';

export default function GuidedTour() {
  const [active, setActive] = useState(false);
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [guest, setGuest] = useState<boolean>(() => isGuestMode());

  // Keep guest flag in sync — tour must dismiss the moment the user signs in.
  useEffect(() => {
    const unsub = subscribeGuestMode((on) => setGuest(on));
    return unsub;
  }, []);

  useEffect(() => {
    // Allow ?tour=1 to force the tour for preview / QA regardless of mode.
    const forceTour = new URLSearchParams(window.location.search).get('tour') === '1';
    // Only run the guided tour for first-time guest sessions.
    if (!guest && !forceTour) { setActive(false); return; }
    if (!forceTour && localStorage.getItem(TOUR_KEY)) return;
    const t = setTimeout(() => setActive(true), 1200);
    return () => clearTimeout(t);
  }, [guest]);

  useLayoutEffect(() => {
    if (!active) return;
    let cancelled = false;
    let tries = 0;
    let raf = 0;

    const measure = () => {
      const el = document.querySelector<HTMLElement>(STEPS[step].selector);
      if (el) {
        const r = el.getBoundingClientRect();
        // If element is offscreen, scroll into view first
        if (r.top < 0 || r.bottom > window.innerHeight) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          setTimeout(() => {
            if (!cancelled) setRect(el.getBoundingClientRect());
          }, 350);
        } else {
          setRect(r);
        }
      } else if (tries++ < 25) {
        setTimeout(measure, 150);
      } else {
        if (step < STEPS.length - 1) setStep(step + 1);
        else finish();
      }
    };
    measure();

    const onUpdate = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>(STEPS[step].selector);
        if (el && !cancelled) setRect(el.getBoundingClientRect());
      });
    };
    window.addEventListener('resize', onUpdate);
    window.addEventListener('scroll', onUpdate, true);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onUpdate);
      window.removeEventListener('scroll', onUpdate, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, step]);

  const finish = () => {
    localStorage.setItem(TOUR_KEY, 'true');
    setActive(false);
  };
  const next = () => (step < STEPS.length - 1 ? setStep(step + 1) : finish());
  const prev = () => step > 0 && setStep(step - 1);

  // Mark body while tour is active so other floating UI (Algo Bot bubble) can hide.
  useEffect(() => {
    if (!active) return;
    document.body.classList.add('guided-tour-active');
    return () => document.body.classList.remove('guided-tour-active');
  }, [active]);

  if (!active) return null;
  const s = STEPS[step];
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  // Spotlight box (clamped)
  const r = rect
    ? {
        top: Math.max(8, rect.top - PADDING),
        left: Math.max(8, rect.left - PADDING),
        width: Math.min(vw - 16, rect.width + PADDING * 2),
        height: Math.min(vh - 16, rect.height + PADDING * 2),
      }
    : null;

  // Tooltip placement
  const tipW = Math.min(TIP_W, vw - 24);
  let tipStyle: React.CSSProperties = {
    left: (vw - tipW) / 2,
    bottom: 24,
    width: tipW,
  };
  if (r) {
    const placement: 'top' | 'bottom' =
      s.placement === 'auto' || !s.placement
        ? r.top + r.height / 2 < vh / 2
          ? 'bottom'
          : 'top'
        : s.placement;

    const spaceBelow = vh - (r.top + r.height) - 16;
    const spaceAbove = r.top - 16;

    let top: number;
    if (placement === 'bottom' && spaceBelow >= TIP_ESTIMATED_H) {
      top = r.top + r.height + 12;
    } else if (placement === 'top' && spaceAbove >= TIP_ESTIMATED_H) {
      top = r.top - TIP_ESTIMATED_H - 4;
    } else if (spaceBelow >= TIP_ESTIMATED_H) {
      top = r.top + r.height + 12;
    } else if (spaceAbove >= TIP_ESTIMATED_H) {
      top = r.top - TIP_ESTIMATED_H - 4;
    } else {
      // Doesn't fit either side – pin to bottom of viewport
      top = vh - TIP_ESTIMATED_H - 16;
    }

    let left = r.left + r.width / 2 - tipW / 2;
    left = Math.max(12, Math.min(left, vw - tipW - 12));
    tipStyle = { top, left, width: tipW };
  }

  // 4 dim panels around the spotlight (avoids SVG mask quirks on mobile)
  const dimBase: React.CSSProperties = {
    position: 'fixed',
    background: 'hsl(var(--background) / 0.78)',
    backdropFilter: 'blur(3px)',
    WebkitBackdropFilter: 'blur(3px)',
  };

  return (
    <div className="fixed inset-0 z-[10000] animate-fade-in">
      {r ? (
        <>
          {/* Top */}
          <div onClick={finish} style={{ ...dimBase, top: 0, left: 0, right: 0, height: r.top }} />
          {/* Bottom */}
          <div
            onClick={finish}
            style={{ ...dimBase, top: r.top + r.height, left: 0, right: 0, bottom: 0 }}
          />
          {/* Left */}
          <div
            onClick={finish}
            style={{ ...dimBase, top: r.top, left: 0, width: r.left, height: r.height }}
          />
          {/* Right */}
          <div
            onClick={finish}
            style={{
              ...dimBase,
              top: r.top,
              left: r.left + r.width,
              right: 0,
              height: r.height,
            }}
          />
          {/* Glow ring around spotlight */}
          <div
            className="pointer-events-none animate-pulse"
            style={{
              position: 'fixed',
              top: r.top,
              left: r.left,
              width: r.width,
              height: r.height,
              borderRadius: 16,
              border: '2px solid hsl(var(--primary))',
              boxShadow:
                '0 0 0 4px hsl(var(--primary) / 0.18), 0 0 32px 4px hsl(var(--primary) / 0.45)',
            }}
          />
        </>
      ) : (
        <div onClick={finish} style={{ ...dimBase, inset: 0 }} />
      )}

      {/* Tooltip */}
      <div
        className="fixed rounded-2xl border border-white/10 bg-card/95 backdrop-blur-xl shadow-2xl p-4 animate-scale-in"
        style={tipStyle}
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

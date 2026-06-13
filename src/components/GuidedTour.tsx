import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X, ChevronRight, ChevronLeft } from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { isGuestMode, setGuestMode, subscribeGuestMode } from '@/lib/guestMode';

type Step = {
  route: string;
  selector: string;
  title: string;
  body: string;
  placement?: 'top' | 'bottom' | 'auto';
  // ms to wait after navigation before searching for the element
  navDelay?: number;
};

// Demo symbol used to showcase the AI Insight button on the stock page.
const DEMO_SYMBOL = 'RELIANCE.NS';

const STEPS: Step[] = [
  {
    route: '/',
    selector: '[data-tour="search"]',
    title: 'Search any market',
    body: 'Type a stock or crypto name to instantly see its chart, live price and AI Insight.',
    placement: 'bottom',
  },
  {
    route: '/',
    selector: '[data-tour="home-tabs"]',
    title: 'Switch what you see',
    body: 'Toggle between Top Movers, your Watchlist and Holdings right from here.',
    placement: 'bottom',
  },
  {
    route: `/stock/${DEMO_SYMBOL}`,
    selector: '[data-tour="ai-insight"]',
    title: 'Tap to get an AI Insight',
    body: 'Inside any stock or crypto, tap “Generate Insight”. Our AI reads the chart, indicators and patterns and gives a bullish, bearish or neutral bias with reasoning. Each insight costs 1 credit.',
    placement: 'top',
    navDelay: 2200,
  },
  {
    route: '/credits',
    selector: '[data-tour="watch-ads"]',
    title: 'Watch an ad, earn a credit',
    body: 'Out of credits? Tap “Watch Ads & Earn Credits” to get +1 credit per short ad — no daily limit. You also get free daily credits, missions, achievements and local-currency top-up packs.',
    placement: 'top',
    navDelay: 700,
  },
  {
    route: '/',
    selector: '[data-tour="bottom-nav"]',
    title: 'Explore the app',
    body: 'Jump between Home, Charts, Crypto, Portfolio and more. Sign in anytime from the profile icon to save your progress. You\'re all set!',
    placement: 'top',
    navDelay: 500,
  },
];

const PADDING = 8;
const TIP_ESTIMATED_H = 220;
const TIP_W = 340;
const TOUR_KEY = 'tour_completed_v5';

export default function GuidedTour() {
  const [active, setActive] = useState(false);
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [guest, setGuest] = useState<boolean>(() => isGuestMode());
  const navigate = useNavigate();
  const location = useLocation();
  const prevStepRef = useRef<number>(-1);

  // Keep guest flag in sync — tour must dismiss the moment the user signs in.
  useEffect(() => {
    const unsub = subscribeGuestMode((on) => setGuest(on));
    return unsub;
  }, []);

  useEffect(() => {
    const forceTour = new URLSearchParams(window.location.search).get('tour') === '1';
    if (forceTour && !guest) {
      setGuestMode(true);
      setGuest(true);
      return;
    }
    if (!guest && !forceTour) { setActive(false); return; }
    if (!forceTour && localStorage.getItem(TOUR_KEY)) return;
    const t = setTimeout(() => setActive(true), 1200);
    return () => clearTimeout(t);
  }, [guest]);

  // Navigate to the step's route whenever the step changes.
  useEffect(() => {
    if (!active) return;
    const target = STEPS[step].route;
    // HashRouter pathname; navigate only if different.
    if (location.pathname !== target) {
      navigate(target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, step]);

  useLayoutEffect(() => {
    if (!active) return;
    let cancelled = false;
    let tries = 0;
    let raf = 0;

    const s = STEPS[step];
    const onRoute = location.pathname === s.route;
    // Clear spotlight while we wait for the target so we don't flash on the wrong element.
    if (prevStepRef.current !== step) {
      setRect(null);
      prevStepRef.current = step;
    }
    if (!onRoute) return; // wait for navigation; effect will re-run on location change

    const initialDelay = s.navDelay ?? 0;

    const waitStable = (el: HTMLElement, lastTop: number, stableCount: number) => {
      if (cancelled) return;
      const r = el.getBoundingClientRect();
      if (Math.abs(r.top - lastTop) < 1) {
        if (stableCount >= 2) {
          if (r.top < 40 || r.bottom > window.innerHeight - 40) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            setTimeout(() => {
              if (!cancelled) setRect(el.getBoundingClientRect());
            }, 450);
          } else {
            setRect(r);
          }
          return;
        }
        setTimeout(() => waitStable(el, r.top, stableCount + 1), 120);
      } else {
        setTimeout(() => waitStable(el, r.top, 0), 120);
      }
    };

    const measure = () => {
      if (cancelled) return;
      const el = document.querySelector<HTMLElement>(s.selector);
      if (el) {
        waitStable(el, Number.NaN, 0);
      } else if (tries++ < 60) {
        setTimeout(measure, 150);
      } else {
        if (step < STEPS.length - 1) setStep(step + 1);
        else finish();
      }
    };
    const startId = setTimeout(measure, initialDelay);

    const onUpdate = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>(s.selector);
        if (el && !cancelled) setRect(el.getBoundingClientRect());
      });
    };
    window.addEventListener('resize', onUpdate);
    window.addEventListener('scroll', onUpdate, true);
    return () => {
      cancelled = true;
      clearTimeout(startId);
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onUpdate);
      window.removeEventListener('scroll', onUpdate, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, step, location.pathname]);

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

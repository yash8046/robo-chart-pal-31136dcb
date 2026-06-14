import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X, ChevronRight, ChevronLeft } from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { isGuestMode, subscribeGuestMode } from '@/lib/guestMode';
import { useAuth } from '@/contexts/AuthContext';
import { setOnboardingActive } from '@/services/adDecisionEngine';

type Step = {
  route: string;
  selector: string;
  title: string;
  body: string;
  placement?: 'top' | 'bottom' | 'auto';
  /** ms to wait after navigation before searching for the element */
  navDelay?: number;
};

// Real demo symbol used to showcase the AI Insight flow on a live stock page.
const DEMO_SYMBOL = 'RELIANCE.NS';

const STEPS: Step[] = [
  {
    route: '/',
    selector: '[data-tour="search"]',
    title: 'Search any market',
    body: 'Type a stock or crypto name to instantly see its chart, live price and AI Insight.',
    placement: 'bottom',
    navDelay: 500,
  },
  {
    route: '/',
    selector: '[data-tour="home-tabs"]',
    title: 'Switch what you see',
    body: 'Toggle between Top Movers, your Watchlist and Holdings right from here.',
    placement: 'bottom',
    navDelay: 500,
  },
  {
    route: `/stock/${DEMO_SYMBOL}`,
    selector: '[data-tour="ai-insight"]',
    title: 'Tap to get an AI Insight',
    body: 'Inside any stock or crypto, tap "Generate Insight". The AI reads the chart, indicators and patterns and gives a BULLISH / BEARISH / NEUTRAL bias with reasoning. Each insight costs 1 credit.',
    placement: 'top',
    navDelay: 2500,
  },
  {
    route: '/credits',
    selector: '[data-tour="watch-ads"]',
    title: 'Watch an ad, earn a credit',
    body: 'Out of credits? Tap "Watch Ads & Earn Credits" to get +1 credit per short ad — no daily limit. You also get free daily credits, missions, achievements and local-currency top-up packs.',
    placement: 'top',
    navDelay: 900,
  },
  {
    route: '/',
    selector: '[data-tour="bottom-nav"]',
    title: 'Explore the app',
    body: 'Jump between Home, Charts, Crypto, Portfolio and more. Sign in anytime from the profile icon to save your progress. You\'re all set!',
    placement: 'top',
    navDelay: 700,
  },
];

const PADDING = 8;
const TIP_ESTIMATED_H = 220;
const TIP_W = 340;
const TOUR_KEY = 'tour_completed_v7';

interface RectInfo {
  rect: DOMRect;
  step: number;
  path: string;
}

export default function GuidedTour() {
  const { user, loading: authLoading } = useAuth();
  const [active, setActive] = useState(false);
  const [step, setStep] = useState(0);
  const [rectInfo, setRectInfo] = useState<RectInfo | null>(null);
  const [guest, setGuest] = useState<boolean>(() => isGuestMode());
  const navigate = useNavigate();
  const location = useLocation();
  const navigatedAtRef = useRef<number>(0);

  // Keep guest flag in sync.
  useEffect(() => {
    const unsub = subscribeGuestMode((on) => setGuest(on));
    return unsub;
  }, []);

  // Decide when to run the tour.
  useEffect(() => {
    if (authLoading) return;
    const forceTour = new URLSearchParams(window.location.search).get('tour') === '1';
    const completed = !!localStorage.getItem(TOUR_KEY);
    if (forceTour) {
      setStep(0);
      setRectInfo(null);
      const t = setTimeout(() => setActive(true), 600);
      return () => clearTimeout(t);
    }
    if (completed) { setActive(false); return; }
    if (guest || user) {
      const t = setTimeout(() => setActive(true), 1200);
      return () => clearTimeout(t);
    }
  }, [guest, user, authLoading]);

  // Suppress all ads while guest mode or the tour is active.
  useEffect(() => {
    const on = active || guest;
    setOnboardingActive(on);
    return () => setOnboardingActive(false);
  }, [active, guest]);

  // Navigate to the step's route whenever the step changes.
  useEffect(() => {
    if (!active) return;
    const target = STEPS[step].route;
    if (location.pathname !== target) {
      navigatedAtRef.current = Date.now();
      navigate(target);
    } else {
      // Same route — mark "navigation time" as now so the settling window applies.
      navigatedAtRef.current = Date.now();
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
    if (!onRoute) return; // wait for navigation; effect re-runs on location change.

    // Post-navigation settling window. Stock-detail needs more time because
    // chart + insight card mount asynchronously.
    const timeSinceNav = Date.now() - navigatedAtRef.current;
    const baseDelay = Math.max(s.navDelay ?? 0, 400);
    const initialDelay = Math.max(0, baseDelay - timeSinceNav);

    const visible = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      return (
        r.width > 4 &&
        r.height > 4 &&
        style.visibility !== 'hidden' &&
        style.display !== 'none' &&
        Number(style.opacity || '1') > 0.05
      );
    };

    const waitStable = (el: HTMLElement, lastTop: number, stableCount: number) => {
      if (cancelled) return;
      if (!visible(el)) {
        setTimeout(() => waitStable(el, Number.NaN, 0), 150);
        return;
      }
      const r = el.getBoundingClientRect();
      if (Math.abs(r.top - lastTop) < 1) {
        if (stableCount >= 2) {
          const commit = (rr: DOMRect) => {
            if (cancelled) return;
            setRectInfo({ rect: rr, step, path: location.pathname });
          };
          if (r.top < 60 || r.bottom > window.innerHeight - 60) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            setTimeout(() => commit(el.getBoundingClientRect()), 500);
          } else {
            commit(r);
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
      // Wait up to ~15s — the AI Insight step needs the stock page to finish loading.
      const maxTries = 100;
      if (el && visible(el)) {
        waitStable(el, Number.NaN, 0);
      } else if (tries++ < maxTries) {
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
        if (el && !cancelled && visible(el)) {
          setRectInfo({ rect: el.getBoundingClientRect(), step, path: location.pathname });
        }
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
    setRectInfo(null);
  };
  // Clear rect synchronously so the next render never shows the previous
  // step's spotlight under the new tooltip — kills the "teleport then settle"
  // flash entirely.
  const next = () => {
    if (step < STEPS.length - 1) {
      setRectInfo(null);
      setStep(step + 1);
    } else finish();
  };
  const prev = () => {
    if (step > 0) {
      setRectInfo(null);
      setStep(step - 1);
    }
  };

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

  // Only render a spotlight if the captured rect corresponds to the CURRENT
  // step + route. Otherwise show a plain dim overlay (no wrong-position flash).
  const validRect =
    rectInfo && rectInfo.step === step && rectInfo.path === location.pathname
      ? rectInfo.rect
      : null;


  // ── Demo-step rendering (dummy stock + AI Insight) ──────────────────────
  if (s.demo === 'ai-insight') {
    const cardW = Math.min(320, vw - 32);
    return (
      <div className="fixed inset-0 z-[10000] animate-fade-in">
        <div
          onClick={finish}
          className="absolute inset-0"
          style={{
            background: 'hsl(var(--background) / 0.82)',
            backdropFilter: 'blur(4px)',
            WebkitBackdropFilter: 'blur(4px)',
          }}
        />

        {/* Dummy stock card centered */}
        <div
          className="absolute left-1/2 -translate-x-1/2 rounded-2xl border border-primary/40 bg-card/95 shadow-2xl p-4 animate-scale-in"
          style={{
            top: Math.max(80, vh / 2 - 240),
            width: cardW,
            boxShadow:
              '0 0 0 4px hsl(var(--primary) / 0.15), 0 0 40px 6px hsl(var(--primary) / 0.45)',
          }}
        >
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Demo • NSE
              </div>
              <div className="text-base font-extrabold text-foreground mt-0.5">DEMOCO</div>
              <div className="text-[11px] text-muted-foreground">Demo Industries Ltd</div>
            </div>
            <div className="text-right">
              <div className="text-lg font-extrabold text-foreground tabular-nums">₹1,432.50</div>
              <div className="text-[11px] font-bold text-emerald-400 flex items-center gap-1 justify-end">
                <TrendingUp className="w-3 h-3" /> +1.85%
              </div>
            </div>
          </div>

          {/* Fake sparkline */}
          <div className="mt-3 h-14 rounded-lg bg-background/60 border border-white/5 grid place-items-center overflow-hidden">
            <svg viewBox="0 0 200 50" className="w-full h-full">
              <defs>
                <linearGradient id="tourSpark" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.4" />
                  <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path
                d="M0,38 L20,32 L40,34 L60,26 L80,28 L100,20 L120,22 L140,14 L160,18 L180,10 L200,12 L200,50 L0,50 Z"
                fill="url(#tourSpark)"
              />
              <path
                d="M0,38 L20,32 L40,34 L60,26 L80,28 L100,20 L120,22 L140,14 L160,18 L180,10 L200,12"
                stroke="hsl(var(--primary))"
                strokeWidth="2"
                fill="none"
              />
            </svg>
          </div>

          {/* Mock AI insight result */}
          <div className="mt-3 rounded-xl border border-emerald-400/30 bg-emerald-400/5 p-3">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-emerald-400/15 grid place-items-center">
                <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                  AI Insight • Sample
                </div>
                <div className="text-[13px] font-extrabold text-foreground">BULLISH BIAS · 68%</div>
              </div>
            </div>
            <p className="mt-1.5 text-[11px] leading-snug text-muted-foreground">
              Price holding above the 50-EMA with rising volume. RSI 58 — momentum building, no
              overbought signal yet.
            </p>
          </div>

          {/* Glowing CTA button (mock) */}
          <div className="mt-3 h-11 rounded-xl bg-primary text-primary-foreground font-bold text-sm grid place-items-center animate-pulse">
            <span className="flex items-center gap-1.5">
              <BarChart3 className="w-4 h-4" /> Generate AI Insight · 1 credit
            </span>
          </div>
        </div>

        {/* Tooltip below the demo card */}
        {renderTooltip({
          s,
          step,
          totalSteps: STEPS.length,
          tipStyle: {
            left: Math.max(12, (vw - Math.min(TIP_W, vw - 24)) / 2),
            bottom: 24,
            width: Math.min(TIP_W, vw - 24),
          },
          next,
          prev,
          finish,
        })}
      </div>
    );
  }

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
      top = vh - TIP_ESTIMATED_H - 16;
    }

    let left = r.left + r.width / 2 - tipW / 2;
    left = Math.max(12, Math.min(left, vw - tipW - 12));
    tipStyle = { top, left, width: tipW };
  }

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
          <div onClick={finish} style={{ ...dimBase, top: 0, left: 0, right: 0, height: r.top }} />
          <div
            onClick={finish}
            style={{ ...dimBase, top: r.top + r.height, left: 0, right: 0, bottom: 0 }}
          />
          <div
            onClick={finish}
            style={{ ...dimBase, top: r.top, left: 0, width: r.left, height: r.height }}
          />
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

      {renderTooltip({ s, step, totalSteps: STEPS.length, tipStyle, next, prev, finish })}
    </div>
  );
}

function renderTooltip({
  s,
  step,
  totalSteps,
  tipStyle,
  next,
  prev,
  finish,
}: {
  s: Step;
  step: number;
  totalSteps: number;
  tipStyle: React.CSSProperties;
  next: () => void;
  prev: () => void;
  finish: () => void;
}) {
  return (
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
        Step {step + 1} of {totalSteps}
      </div>
      <h3 className="text-base font-bold text-foreground pr-8">{s.title}</h3>
      <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{s.body}</p>

      <div className="flex gap-1.5 mt-3">
        {Array.from({ length: totalSteps }).map((_, i) => (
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
          {step === totalSteps - 1 ? 'Finish' : 'Next'}
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X, ChevronRight, ChevronLeft } from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { isGuestMode, subscribeGuestMode } from '@/lib/guestMode';
import { useAuth } from '@/contexts/AuthContext';
import { setOnboardingActive } from '@/services/adDecisionEngine';
import { setTourActive } from '@/lib/tourState';
import { haptics } from '@/lib/haptics';
import { IS_NATIVE } from '@/lib/isNative';

type Step = {
  route: string;
  selector: string;
  title: string;
  body: string;
  placement?: 'top' | 'bottom' | 'auto';
  /** ms to wait after navigation before searching for the element */
  navDelay?: number;
  /** Pin copy away from unstable scroll targets. */
  pinnedTooltip?: 'top';
  /** One-time viewport positioning for deep scroll targets. */
  targetViewportY?: number;
  /** Commit only stable rects to avoid jumpy spotlights during page mount. */
  stableTarget?: boolean;
  /** Skip this step on web/desktop — only applies inside the native shell. */
  nativeOnly?: boolean;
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
    navDelay: 200,
  },
  {
    route: '/',
    selector: '[data-tour="home-tabs"]',
    title: 'Switch what you see',
    body: 'Toggle between Top Movers, your Watchlist and Holdings right from here.',
    placement: 'bottom',
    navDelay: 200,
  },
  {
    route: `/stock/${DEMO_SYMBOL}`,
    selector: 'button[data-tour="ai-insight"]',
    title: 'Tap to get an AI Insight',
    body: 'Inside any stock or crypto, tap "Generate Insight". The AI reads the chart, indicators and patterns and gives a BULLISH / BEARISH / NEUTRAL bias with reasoning. Each insight costs 1 credit.',
    placement: 'top',
    navDelay: 0,
    pinnedTooltip: 'top',
    targetViewportY: 0.78,
    stableTarget: false,
  },
  {
    route: '/credits',
    selector: '[data-tour="watch-ads"]',
    title: 'Watch an ad, earn a credit',
    body: 'Out of credits? Tap "Watch Ads & Earn Credits" to get +1 credit per short ad — no daily limit. You also get achievements and local-currency top-up packs, or upgrade to Pro/Elite for monthly credits.',
    placement: 'top',
    navDelay: 400,
    nativeOnly: true,
  },
  {
    route: '/portfolio',
    selector: '[data-tour="portfolio-metrics"]',
    title: 'Your practice portfolio — virtual money only',
    body: 'This is a DEMO / paper-trading portfolio. You start with ₹1,00,00,000 ($100,000 in Global mode) of virtual cash — not real money. Buy, sell and run SIPs freely to practise: nothing here can be deposited or withdrawn.',
    placement: 'bottom',
    navDelay: 400,
  },
  {
    route: '/',
    selector: '[data-tour="bottom-nav"]',
    title: 'Explore the app',
    body: 'Jump between Home, Charts, Crypto, Portfolio and more. Sign in anytime from the profile icon to save your progress. You\'re all set!',
    placement: 'top',
    navDelay: 300,
    nativeOnly: true,
  },
];

// On web/desktop, skip native-only steps (rewarded-ads CTA and the mobile
// bottom nav don't exist in the web shell, so they would silently stall the
// tour and block the user from entering the app).
const ACTIVE_STEPS: Step[] = STEPS.filter(s => IS_NATIVE || !s.nativeOnly);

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
    // Never run the tour while the device is offline — the spotlight would
    // sit on top of the <NoInternetOverlay>, making both unusable.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setActive(false);
      return;
    }
    if (forceTour) {
      setStep(0);
      setRectInfo(null);
      const t = setTimeout(() => setActive(true), 250);
      return () => clearTimeout(t);
    }
    if (completed) { setActive(false); return; }
    // A guest who landed here from a shared/website link wants the page they
    // clicked, not a product tour that would navigate them away from it.
    if (sessionStorage.getItem('algo_guest_deeplink') === '1') { setActive(false); return; }
    // Guest-only. Signed-in users go straight into the app: running the tour
    // for them collided with the daily-reward popup on first launch.
    if (guest && !user) {
      const t = setTimeout(() => setActive(true), 500);
      return () => clearTimeout(t);
    }
    setActive(false);
  }, [guest, user, authLoading]);

  // Suppress all ads while guest mode or the tour is active.
  useEffect(() => {
    const on = active || guest;
    setOnboardingActive(on);
    setTourActive(active);
    return () => { setOnboardingActive(false); setTourActive(false); };
  }, [active, guest]);

  // Navigate to the step's route whenever the step changes.
  useEffect(() => {
    if (!active) return;
    const target = ACTIVE_STEPS[step].route;
    if (location.pathname !== target) {
      navigatedAtRef.current = Date.now();
      navigate(target, step === 2 ? { state: { guidedTourStep: 3 } } : undefined);
    } else {
      navigatedAtRef.current = Date.now();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, step]);

  useLayoutEffect(() => {
    if (!active) return;
    let cancelled = false;
    let tries = 0;
    let pollId = 0;
    let rafTrack = 0;
    let lastRectKey = '';

    const s = ACTIVE_STEPS[step];
    const onRoute = location.pathname === s.route;
    if (!onRoute) return;

    // Post-navigation settling — much shorter than before. Stock-detail still
    // needs more time because the chart mounts async, but everything else is
    // near-instant.
    const timeSinceNav = Date.now() - navigatedAtRef.current;
    const baseDelay = s.navDelay ?? 0;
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

    const getScrollParent = (el: HTMLElement): HTMLElement | Window => {
      if (step === 2) {
        const stockScroller = document.querySelector<HTMLElement>('[data-tour-scroll="stock-detail"]');
        if (stockScroller) return stockScroller;
      }
      let node = el.parentElement;
      while (node && node !== document.body) {
        const style = window.getComputedStyle(node);
        if (/(auto|scroll)/.test(`${style.overflowY}${style.overflow}`) && node.scrollHeight > node.clientHeight) {
          return node;
        }
        node = node.parentElement;
      }
      return window;
    };

    // Continuous tracking via rAF loop — keeps the spotlight glued to the
    // element even when surrounding content shifts (images decoding, charts
    // mounting, fonts loading). Cheap because we only setState when the rect
    // actually changes.
    const startTracking = (el: HTMLElement) => {
      const freezeAfterCommit = !!s.stableTarget;
      let committed = false;
      let stableKey = '';
      let stableFrames = 0;
      const tick = () => {
        if (cancelled) return;
        if (!visible(el)) {
          rafTrack = requestAnimationFrame(tick);
          return;
        }
        const r = el.getBoundingClientRect();
        const key = `${Math.round(r.top)}|${Math.round(r.left)}|${Math.round(r.width)}|${Math.round(r.height)}`;
        if (s.stableTarget && !committed) {
          stableFrames = key === stableKey ? stableFrames + 1 : 0;
          stableKey = key;
          if (stableFrames < 2) {
            rafTrack = requestAnimationFrame(tick);
            return;
          }
        }
        if (key !== lastRectKey) {
          lastRectKey = key;
          committed = true;
          setRectInfo({ rect: r, step, path: location.pathname });
        }
        if (freezeAfterCommit && committed) return;
        rafTrack = requestAnimationFrame(tick);
      };
      rafTrack = requestAnimationFrame(tick);
    };

    const measure = () => {
      if (cancelled) return;
      const el = document.querySelector<HTMLElement>(s.selector);
      const maxTries = 120; // ~9.6s at 80ms — plenty for the stock page
      if (el && visible(el)) {
        // One instant scroll only. Step 3 is pinned to a viewport band so the
        // copy never chases or covers the Generate Insight button.
        const r = el.getBoundingClientRect();
        const targetY = s.targetViewportY != null ? window.innerHeight * s.targetViewportY : window.innerHeight / 2;
        const desiredTop = targetY - r.height / 2;
        const needsScroll = r.top < 40 || r.bottom > window.innerHeight - 40 || (s.targetViewportY != null && Math.abs(r.top - desiredTop) > 24);
        if (needsScroll) {
          const scroller = getScrollParent(el);
          if (scroller === window) window.scrollBy({ top: r.top - desiredTop, behavior: 'auto' });
          else (scroller as HTMLElement).scrollTop += r.top - desiredTop;
        }
        startTracking(el);
      } else if (tries++ < maxTries) {
        pollId = window.setTimeout(measure, 60);
      } else {
        if (step < ACTIVE_STEPS.length - 1) setStep(step + 1);
        else finish();
      }
    };
    const startId = window.setTimeout(measure, initialDelay);

    return () => {
      cancelled = true;
      clearTimeout(startId);
      clearTimeout(pollId);
      cancelAnimationFrame(rafTrack);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, step, location.pathname]);

  const finish = () => {
    haptics.success();
    localStorage.setItem(TOUR_KEY, 'true');
    setActive(false);
    setRectInfo(null);
  };
  // Clear rect synchronously so the next render never shows the previous
  // step's spotlight under the new tooltip — kills the "teleport then settle"
  // flash entirely.
  const next = () => {
    haptics.medium();
    if (step < ACTIVE_STEPS.length - 1) {
      setRectInfo(null);
      setStep(step + 1);
    } else finish();
  };
  const prev = () => {
    haptics.medium();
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
  const s = ACTIVE_STEPS[step];
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  // Only render a spotlight if the captured rect corresponds to the CURRENT
  // step + route. Otherwise show a plain dim overlay (no wrong-position flash).
  const validRect =
    rectInfo && rectInfo.step === step && rectInfo.path === location.pathname
      ? rectInfo.rect
      : null;

  // Spotlight box (clamped) — based on the validated rect for the current step.
  const r = validRect
    ? {
        top: Math.max(8, validRect.top - PADDING),
        left: Math.max(8, validRect.left - PADDING),
        width: Math.min(vw - 16, validRect.width + PADDING * 2),
        height: Math.min(vh - 16, validRect.height + PADDING * 2),
      }
    : null;

  // Do not render the tooltip until the current step's target is measured.
  // This prevents the first frame from appearing at the bottom, then jumping
  // to the real highlighted element once async page content settles.
  const ready = !!r;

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
    if (s.pinnedTooltip === 'top') {
      tipStyle = { top: Math.max(12, Math.min(72, r.top - TIP_ESTIMATED_H - 12)), left: (vw - tipW) / 2, width: tipW };
    }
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
        <div style={{ ...dimBase, inset: 0 }} />
      )}

      {ready && renderTooltip({ s, step, totalSteps: ACTIVE_STEPS.length, tipStyle, next, prev, finish })}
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

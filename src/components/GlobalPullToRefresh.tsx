import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, RefreshCw, Sparkles } from 'lucide-react';
import { IS_NATIVE } from '@/lib/isNative';
import { haptics } from '@/lib/haptics';
import { useQueryClient } from '@tanstack/react-query';
import { useCryptoStore } from '@/stores/cryptoStore';
import { useLiveMarketStore } from '@/stores/liveMarketStore';
import { useTradingStore } from '@/stores/tradingStore';

const THRESHOLD = 78;
const MAX_PULL = 154;
const DAMPING = 0.48;
const START_DELTA = 12;
/** The spinner stays at least long enough to be seen, and never waits on a slow request for longer than this. */
const SPIN_MIN_MS = 600;
const SPIN_MAX_MS = 4_000;
const after = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function findScrollableAncestor(el: Element | null): HTMLElement {
  let node: Element | null = el;
  while (node && node !== document.body && node !== document.documentElement) {
    const style = window.getComputedStyle(node);
    const canScroll = /(auto|scroll)/.test(style.overflowY) && (node as HTMLElement).scrollHeight > (node as HTMLElement).clientHeight + 1;
    if (canScroll) return node as HTMLElement;
    node = node.parentElement;
  }
  return (document.scrollingElement || document.documentElement) as HTMLElement;
}

function canStartFrom(target: EventTarget | null) {
  const el = target instanceof Element ? target : null;
  if (!el) return false;
  if (el.closest('button, a, input, textarea, select, [contenteditable="true"], [role="button"], [role="slider"], [data-no-pull-refresh], .chart-gpu, canvas')) return false;
  const scroller = findScrollableAncestor(el);
  return scroller.scrollTop <= 1;
}

export default function GlobalPullToRefresh() {
  const queryClient = useQueryClient();
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const pullRef = useRef(0);
  const startYRef = useRef(0);
  const activeRef = useRef(false);
  const armedRef = useRef(false);
  const rafRef = useRef<number | null>(null);

  const commitPull = useCallback((next: number) => {
    pullRef.current = next;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => setPull(next));
  }, []);

  const finish = useCallback(() => {
    if (!activeRef.current) return;
    activeRef.current = false;
    document.documentElement.classList.remove('ptr-active');

    if (pullRef.current >= THRESHOLD) {
      haptics.success();
      setRefreshing(true);
      commitPull(THRESHOLD);
      // New data for the page on screen. Reloading the document instead restarted the whole app:
      // sign-in, plans, ads and the native plugins, with several seconds of empty screens.
      const { stockSubs, markStockNextDue } = useLiveMarketStore.getState();
      Object.keys(stockSubs).forEach(key => markStockNextDue(key, Date.now()));
      const fresh = Promise.allSettled([
        queryClient.invalidateQueries(),
        useTradingStore.getState().loadFromDB(),
        useCryptoStore.getState().loadFromDB(),
      ]);
      window.dispatchEvent(new CustomEvent('algo:pull-refresh')); // PageTransition remounts the page
      void Promise.all([after(SPIN_MIN_MS), Promise.race([fresh, after(SPIN_MAX_MS)])]).then(() => {
        setRefreshing(false);
        commitPull(0);
      });
    } else {
      commitPull(0);
    }
  }, [commitPull, queryClient]);

  useEffect(() => {
    const startXRef = { current: 0 };
    const start = (clientX: number, clientY: number, target: EventTarget | null, allowAnyY = false) => {
      if (refreshing || !canStartFrom(target)) return;
      if (!allowAnyY && clientY > 96) return;
      activeRef.current = true;
      armedRef.current = false;
      startYRef.current = clientY;
      startXRef.current = clientX;
    };

    const move = (clientX: number, clientY: number, event: Event) => {
      if (!activeRef.current || refreshing) return;
      const dy = clientY - startYRef.current;
      const dx = clientX - startXRef.current;
      // Horizontal-dominant gesture — user is swiping a carousel/rail.
      // Bail so PTR never preventDefault()s their swipe.
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
        activeRef.current = false;
        commitPull(0);
        return;
      }
      if (dy <= START_DELTA) {
        commitPull(0);
        return;
      }
      document.documentElement.classList.add('ptr-active');
      const pullDelta = dy - START_DELTA;
      const eased = Math.min(MAX_PULL, Math.pow(pullDelta, 0.88) * DAMPING + pullDelta * 0.18);
      commitPull(eased);
      if (!armedRef.current && eased >= THRESHOLD) {
        armedRef.current = true;
        haptics.selection();
      } else if (armedRef.current && eased < THRESHOLD * 0.86) {
        armedRef.current = false;
      }
      if (event.cancelable) event.preventDefault();
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length > 1) { activeRef.current = false; commitPull(0); return; }
      const t = e.touches[0];
      start(t?.clientX ?? 0, t?.clientY ?? 0, e.target, true);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 1) { activeRef.current = false; commitPull(0); return; }
      const t = e.touches[0];
      move(t?.clientX ?? 0, t?.clientY ?? 0, e);
    };
    // NOTE: Pull-to-refresh is intentionally TOUCH-ONLY.
    // Previously we also listened on mousedown/mousemove/mouseup, but on
    // desktop that caused accidental full-page reloads: clicking near the
    // top of the viewport (e.g. inside a centered popup header, a toast
    // action button, or any promo dialog) and moving the mouse downward
    // even a few px armed PTR and reloaded the whole site — users
    // perceived this as "the website restarting for no reason" right
    // after a popup appeared. Desktops have a real refresh button; PTR
    // belongs on touch surfaces only.
    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchmove', onTouchMove, { passive: false });
    document.addEventListener('touchend', finish, { passive: true });
    document.addEventListener('touchcancel', finish, { passive: true });

    return () => {
      document.documentElement.classList.remove('ptr-active');
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('touchend', finish);
      document.removeEventListener('touchcancel', finish);
    };
  }, [commitPull, finish, refreshing]);

  const progress = Math.min(pull / THRESHOLD, 1);
  const visible = pull > 1 || refreshing;
  const ready = progress >= 1;

  if (!visible) return null;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-[320] flex justify-center px-4"
      style={{
        top: `calc(env(safe-area-inset-top, 0px) + ${Math.min(52, 8 + pull * 0.36)}px)`,
        opacity: Math.min(1, progress + 0.12),
        transform: `scale(${0.86 + progress * 0.14})`,
        transition: refreshing || pull === 0 ? 'top 260ms var(--ease-material-decel), opacity 180ms ease, transform 260ms var(--ease-material-decel)' : 'none',
      }}
    >
      <div className={`relative grid h-14 min-w-14 place-items-center rounded-full border border-primary/35 bg-card/90 shadow-[0_14px_42px_hsl(var(--primary)/0.28)] ${IS_NATIVE ? '' : 'backdrop-blur-xl'}`}>
        <div
          className="absolute inset-[-7px] rounded-full border border-primary/20"
          style={{ transform: `scale(${0.72 + progress * 0.34})`, opacity: 0.2 + progress * 0.55 }}
        />
        <div
          className="absolute inset-[-2px] rounded-full"
          style={{
            background: `conic-gradient(hsl(var(--primary)) ${progress * 360}deg, hsl(var(--border) / 0.35) 0deg)`,
            mask: 'radial-gradient(farthest-side, transparent calc(100% - 3px), black calc(100% - 2px))',
            WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 3px), black calc(100% - 2px))',
          }}
        />
        {refreshing ? (
          <RefreshCw className="h-5 w-5 animate-spin text-primary" />
        ) : ready ? (
          <Check className="h-5 w-5 text-primary" />
        ) : (
          <Sparkles className="h-5 w-5 text-primary" style={{ transform: `rotate(${progress * 180}deg)` }} />
        )}
      </div>
    </div>
  );
}
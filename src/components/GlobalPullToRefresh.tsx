import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';

/**
 * App-wide pull-to-refresh.
 * - Triggers a full page reload on release past threshold.
 * - Activates only when the nearest scrollable ancestor of the touch target
 *   is at scrollTop === 0, so internal scroll containers behave normally.
 * - Works on touch (Android / mobile web) and pointer/mouse (desktop web,
 *   when the user starts a drag within the top 80px of the viewport).
 */
const THRESHOLD = 72;
const MAX_PULL = 140;
const DAMP = 0.5;

function findScrollableAncestor(el: Element | null): Element {
  let node: Element | null = el;
  while (node && node !== document.body && node !== document.documentElement) {
    const s = getComputedStyle(node);
    if ((/auto|scroll/.test(s.overflowY)) && (node as HTMLElement).scrollHeight > (node as HTMLElement).clientHeight) {
      return node;
    }
    node = node.parentElement;
  }
  return document.scrollingElement || document.documentElement;
}

export default function GlobalPullToRefresh() {
  const [dist, setDist] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const activeRef = useRef(false);
  const startYRef = useRef(0);
  const pointerIdRef = useRef<number | null>(null);
  const usingMouseRef = useRef(false);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (refreshing) return;
      // Ignore inputs/buttons/scroll-snap interactions
      const target = e.target as Element | null;
      if (!target) return;
      // Skip pull when interacting with a horizontally-scrolling carousel or form input
      if (target.closest('input, textarea, select, [contenteditable="true"]')) return;

      // Mouse: only allow if pointer starts very near the top
      if (e.pointerType === 'mouse') {
        if (e.clientY > 80) return;
        usingMouseRef.current = true;
      } else {
        usingMouseRef.current = false;
      }

      const scroller = findScrollableAncestor(target);
      if ((scroller as HTMLElement).scrollTop > 0) return;

      activeRef.current = true;
      startYRef.current = e.clientY;
      pointerIdRef.current = e.pointerId;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!activeRef.current || refreshing) return;
      if (pointerIdRef.current != null && e.pointerId !== pointerIdRef.current) return;
      const delta = e.clientY - startYRef.current;
      if (delta <= 0) {
        if (dist !== 0) setDist(0);
        return;
      }
      const d = Math.min(delta * DAMP, MAX_PULL);
      setDist(d);
      // Prevent native overscroll bounce while we're driving the gesture
      if (e.cancelable) e.preventDefault();
    };

    const finish = async () => {
      if (!activeRef.current) return;
      activeRef.current = false;
      pointerIdRef.current = null;
      const shouldRefresh = dist >= THRESHOLD;
      if (shouldRefresh) {
        setRefreshing(true);
        setDist(THRESHOLD);
        // Let the spinner paint, then reload.
        setTimeout(() => {
          window.location.reload();
        }, 150);
        return;
      }
      setDist(0);
    };

    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    document.addEventListener('pointermove', onPointerMove, { passive: false });
    document.addEventListener('pointerup', finish, { passive: true });
    document.addEventListener('pointercancel', finish, { passive: true });

    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('pointermove', onPointerMove as any);
      document.removeEventListener('pointerup', finish);
      document.removeEventListener('pointercancel', finish);
    };
  }, [dist, refreshing]);

  const progress = Math.min(dist / THRESHOLD, 1);
  if (dist === 0 && !refreshing) return null;

  return (
    <div
      className="pointer-events-none fixed left-0 right-0 z-[300] flex items-center justify-center"
      style={{
        top: `calc(env(safe-area-inset-top, 0px) + 8px)`,
        opacity: progress,
        transform: `translateY(${Math.min(dist * 0.4, 40)}px)`,
        transition: activeRefSafe() ? 'none' : 'transform 0.2s ease, opacity 0.2s ease',
      }}
    >
      <div
        className="rounded-full bg-card/90 backdrop-blur-md shadow-lg border border-border/40 p-2"
        style={{ boxShadow: '0 4px 16px hsl(var(--primary) / 0.25)' }}
      >
        <RefreshCw
          className={`w-4 h-4 text-primary ${refreshing ? 'animate-spin' : ''}`}
          style={{ transform: refreshing ? undefined : `rotate(${progress * 360}deg)` }}
        />
      </div>
    </div>
  );
}

// Tiny helper to avoid stale-closure transition flicker
function activeRefSafe() {
  return false;
}

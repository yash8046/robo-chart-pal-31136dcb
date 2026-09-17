import { useEffect, useState } from 'react';

/**
 * One shared 1-second heartbeat for every live countdown in the app.
 *
 * Previously each countdown (open orders, credits reset, promo timer, analysis
 * freshness) created its own setInterval, so a single screen could run several
 * independent 1s timers — and they kept firing while the app was backgrounded.
 *
 * A single interval is created only while at least one component subscribes,
 * it is torn down when the last subscriber unmounts, and it pauses while the
 * document is hidden (with an immediate tick on return so the value shown is
 * never stale).
 */
type Listener = (now: number) => void;

const listeners = new Set<Listener>();
let intervalId: number | undefined;
let visibilityBound = false;

function emit() {
  const now = Date.now();
  for (const listener of listeners) {
    try {
      listener(now);
    } catch {
      /* a broken consumer must not stop the shared tick */
    }
  }
}

function start() {
  if (intervalId !== undefined || listeners.size === 0) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  intervalId = window.setInterval(emit, 1000);
}

function stop() {
  if (intervalId === undefined) return;
  window.clearInterval(intervalId);
  intervalId = undefined;
}

function onVisibilityChange() {
  if (typeof document !== 'undefined' && document.hidden) {
    stop();
    return;
  }
  emit(); // catch up immediately, then resume ticking
  start();
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  if (!visibilityBound && typeof document !== 'undefined') {
    visibilityBound = true;
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  start();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) stop();
  };
}

/**
 * Returns a timestamp that advances once per second while the component is
 * mounted, the app is in the foreground and `active` is true.
 */
export function useSecondTick(active = true): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    return subscribe(setNow);
  }, [active]);

  return now;
}

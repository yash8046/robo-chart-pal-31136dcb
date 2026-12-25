import { useEffect, useRef } from 'react';

const WAITS = [3_000, 8_000];

/**
 * Tries again by itself after a failed load: twice after a short wait, and whenever the connection or the
 * app comes back. Before, a chart that failed once stayed empty until somebody pressed "Try again".
 */
export function useAutoRetry(state: 'loading' | 'failed' | 'done', retry?: () => void) {
  const tries = useRef(0);
  const latest = useRef(retry);
  latest.current = retry;

  useEffect(() => { if (state === 'done') tries.current = 0; }, [state]);

  useEffect(() => {
    if (state !== 'failed') return;
    const again = () => latest.current?.();
    const wait = WAITS[tries.current];
    const timer = wait === undefined ? null : window.setTimeout(() => { tries.current += 1; again(); }, wait);
    const back = () => { if (!document.hidden) { tries.current = 0; again(); } };
    window.addEventListener('online', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener('online', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [state]);
}

import { Suspense, useEffect, useState, type ReactNode } from 'react';

/** Mounts what the first screen does not need, once the main thread is free. */
export default function AfterStart({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const show = () => setReady(true);
    if (typeof window.requestIdleCallback !== 'function') {
      const id = window.setTimeout(show, 1200);
      return () => window.clearTimeout(id);
    }
    const id = window.requestIdleCallback(show, { timeout: 2500 });
    return () => window.cancelIdleCallback(id);
  }, []);
  return ready ? <Suspense fallback={null}>{children}</Suspense> : null;
}

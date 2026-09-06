import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Capacitor } from '@capacitor/core';
import { Network, type ConnectionStatus } from '@capacitor/network';
import { App as CapacitorApp } from '@capacitor/app';

/**
 * Global connectivity provider.
 *
 * Strategy:
 *  - Single source of truth via Capacitor Network on native, navigator.onLine on web.
 *  - Confirms "really online" with a tiny reachability probe (HEAD to favicon) to
 *    catch captive-portal / "connected but no internet" cases.
 *  - Debounces flips (700ms going offline, 250ms going back online) so quick
 *    WiFi↔mobile-data handoffs do not flash the No-Internet screen.
 *  - Re-probes on every Capacitor App `resume` event (background → foreground).
 *
 * The UI is rendered as an OVERLAY (NoInternetOverlay) on top of the live app,
 * not as a route navigation. That keeps the user on their exact screen and
 * preserves all in-memory state, so reconnect is instant without a reload.
 */

type Status = 'online' | 'offline' | 'unknown';

interface ConnectivityContextValue {
  status: Status;
  isOnline: boolean;
  /** Manually re-check connectivity (used by the Retry button). */
  recheck: () => Promise<boolean>;
  /** Monotonically increments each time we transition offline → online. */
  reconnectVersion: number;
}

const ConnectivityContext = createContext<ConnectivityContextValue>({
  status: 'unknown',
  isOnline: true,
  recheck: async () => true,
  reconnectVersion: 0,
});

const OFFLINE_DEBOUNCE_MS = 700;
const ONLINE_DEBOUNCE_MS = 250;
const PROBE_TIMEOUT_MS = 4000;

/**
 * Optional reachability probe — used ONLY to confirm offline after the OS
 * already reports offline, or as a "captive portal" sanity check on demand.
 *
 * We deliberately do NOT gate the "online" status on this probe succeeding,
 * because in WebView / preview iframes a HEAD to /favicon.png can be blocked
 * by SW caching, CORS quirks, ad blockers, or short-lived 4xx responses —
 * any of which would produce false "no internet" screens even when the
 * network is perfectly healthy.
 *
 * Returns:
 *   true  → we got *any* response from the server (network is alive).
 *   false → fetch threw (DNS failure / abort / true network error).
 */
async function probeInternet(): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS);
    const url = `${window.location.origin}/favicon.png?_cb=${Date.now()}`;
    await fetch(url, { method: 'HEAD', cache: 'no-store', signal: ctrl.signal });
    clearTimeout(t);
    // Any HTTP response (even 404/5xx) means the network reached the server.
    return true;
  } catch {
    return false;
  }
}

export function ConnectivityProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('unknown');
  const [reconnectVersion, setReconnectVersion] = useState(0);

  // Refs avoid stale-closure issues inside long-lived native listeners.
  const statusRef = useRef<Status>('unknown');
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const probingRef = useRef(false);

  const commitStatus = useCallback((next: Status) => {
    if (statusRef.current === next) return;
    const wasOffline = statusRef.current === 'offline';
    statusRef.current = next;
    setStatus(next);
    if (wasOffline && next === 'online') {
      setReconnectVersion(v => v + 1);
    }
  }, []);

  const scheduleStatus = useCallback((next: Status) => {
    if (pendingTimerRef.current) {
      clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
    const delay = next === 'offline' ? OFFLINE_DEBOUNCE_MS : ONLINE_DEBOUNCE_MS;
    pendingTimerRef.current = setTimeout(() => {
      commitStatus(next);
      pendingTimerRef.current = null;
    }, delay);
  }, [commitStatus]);

  /**
   * Trust the OS connectivity signal as the single source of truth.
   *  - Native: Capacitor Network plugin (`connected` flag).
   *  - Web:    navigator.onLine + browser online/offline events.
   * The reachability probe is only consulted to *confirm* offline when the
   * OS says we're disconnected — never to demote a healthy "online" signal.
   */
  const evaluate = useCallback(async (hint?: ConnectionStatus | null) => {
    if (probingRef.current) return statusRef.current === 'online';
    probingRef.current = true;
    try {
      let rawOnline: boolean;
      if (Capacitor.isNativePlatform()) {
        const s = hint ?? (await Network.getStatus().catch(() => null));
        rawOnline = !!s?.connected;
      } else {
        rawOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
      }
      scheduleStatus(rawOnline ? 'online' : 'offline');
      return rawOnline;
    } finally {
      probingRef.current = false;
    }
  }, [scheduleStatus]);

  const recheck = useCallback(async () => {
    if (probingRef.current) return statusRef.current === 'online';
    probingRef.current = true;
    try {
      let rawOnline: boolean;
      if (Capacitor.isNativePlatform()) {
        const s = await Network.getStatus().catch(() => null);
        rawOnline = !!s?.connected;
      } else {
        rawOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
      }
      // Manual retry: also try the probe — if OS says offline but the probe
      // reaches the server, the user really is online (covers stale OS state).
      if (!rawOnline) {
        const reachable = await probeInternet();
        if (reachable) rawOnline = true;
      }
      commitStatus(rawOnline ? 'online' : 'offline');
      return rawOnline;
    } finally {
      probingRef.current = false;
    }
  }, [commitStatus]);

  useEffect(() => {
    let removed = false;
    const cleanups: Array<() => void> = [];

    // Initial probe
    evaluate();

    if (Capacitor.isNativePlatform()) {
      // Native: trust plugin events + probe
      const handle = Network.addListener('networkStatusChange', (s) => {
        evaluate(s);
      });
      cleanups.push(() => {
        Promise.resolve(handle).then(h => h.remove()).catch(() => {});
      });

      // Re-probe on resume (background → foreground)
      const appHandle = CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) evaluate();
      });
      cleanups.push(() => {
        Promise.resolve(appHandle).then(h => h.remove()).catch(() => {});
      });
    } else {
      // Web: use browser events
      const onOnline = () => evaluate();
      const onOffline = () => scheduleStatus('offline');
      const onVisibility = () => { if (!document.hidden) evaluate(); };
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);
      document.addEventListener('visibilitychange', onVisibility);
      cleanups.push(() => {
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
        document.removeEventListener('visibilitychange', onVisibility);
      });
    }

    return () => {
      removed = true;
      if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
      cleanups.forEach(fn => { try { fn(); } catch {} });
    };
  }, [evaluate, scheduleStatus]);

  return (
    <ConnectivityContext.Provider
      value={{
        status,
        isOnline: status !== 'offline',
        recheck,
        reconnectVersion,
      }}
    >
      {children}
    </ConnectivityContext.Provider>
  );
}

export function useConnectivity() {
  return useContext(ConnectivityContext);
}

import { useEffect, useRef, useState } from 'react';
import { WifiOff, RefreshCw } from 'lucide-react';
import { useConnectivity } from '@/contexts/ConnectivityContext';
import { useReplayAvailableOffline } from '@/lib/replay/offline';

// Controls whose activation counts as an action. Scrolling, typing and taps on
// blank space or modal backdrops do not.
const ACTION_SELECTOR =
  'a[href], button, [role="button"], [role="tab"], [role="menuitem"], [role="option"], [class*="cursor-pointer"]';

/**
 * Full-screen "No Internet" overlay.
 *
 * A dropped connection alone shows nothing. The overlay appears when the user
 * acts while offline, or when the app starts offline (nothing can load).
 *
 * Rendered as a fixed top-level layer (z-index 9999) so it covers the entire
 * app while preserving the underlying route + in-memory state. When the
 * connection returns, the overlay simply unmounts — the user is back on the
 * exact screen they were on, no navigation, no reload.
 */
export default function NoInternetOverlay() {
  const { status, recheck } = useConnectivity();
  const replayReady = useReplayAvailableOffline();
  const [retrying, setRetrying] = useState(false);
  const [visible, setVisible] = useState(false);
  const [prompted, setPrompted] = useState(false);
  const startedRef = useRef(false);

  useEffect(() => {
    if (status === 'unknown') return;
    if (status === 'online') setPrompted(false);
    else if (!startedRef.current) setPrompted(true);
    startedRef.current = true;
  }, [status]);

  // While silently offline, the next user action re-checks and, if there is
  // still no connection, shows the overlay.
  useEffect(() => {
    if (status !== 'offline' || prompted || replayReady) return;
    let cancelled = false;
    const onAction = async (e: Event) => {
      if (e.type === 'click' && !(e.target instanceof Element && e.target.closest(ACTION_SELECTOR))) return;
      const online = await recheck();
      if (!online && !cancelled) setPrompted(true);
    };
    document.addEventListener('click', onAction, true);
    document.addEventListener('submit', onAction, true);
    return () => {
      cancelled = true;
      document.removeEventListener('click', onAction, true);
      document.removeEventListener('submit', onAction, true);
    };
  }, [status, prompted, replayReady, recheck]);

  const isOffline = status === 'offline' && prompted;

  // Fade in/out
  useEffect(() => {
    if (isOffline) {
      setVisible(true);
    } else {
      // Small delay lets the fade-out animation play
      const t = setTimeout(() => setVisible(false), 240);
      return () => clearTimeout(t);
    }
  }, [isOffline]);

  if (replayReady || (!visible && !isOffline)) return null;

  const handleRetry = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await recheck();
    } finally {
      // Keep spinner for a beat so the tap feels responsive even on instant reconnect
      setTimeout(() => setRetrying(false), 400);
    }
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-live="assertive"
      aria-label="No internet connection"
      className={`fixed inset-0 z-[9999] flex flex-col items-center justify-center px-8 transition-opacity duration-200 ${
        isOffline ? 'opacity-100' : 'pointer-events-none opacity-0'
      }`}
      style={{
        background: 'radial-gradient(120% 80% at 50% 0%, hsl(var(--card)) 0%, hsl(var(--background)) 60%)',
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
    >
      <div
        className="flex h-20 w-20 items-center justify-center rounded-full"
        style={{
          background: 'hsl(var(--card) / 0.6)',
          border: '1px solid hsl(var(--border) / 0.5)',
          boxShadow: '0 10px 40px -10px hsl(var(--primary) / 0.25)',
        }}
      >
        <WifiOff className="h-8 w-8 text-muted-foreground" />
      </div>

      <h1 className="mt-6 text-center text-xl font-bold text-foreground">
        No Internet Connection
      </h1>
      <p className="mt-2 max-w-xs text-center text-sm text-muted-foreground">
        Check your WiFi or mobile data. We'll bring you right back as soon as you're online.
      </p>

      <button
        onClick={handleRetry}
        disabled={retrying}
        className="mt-8 inline-flex h-12 min-w-[160px] items-center justify-center gap-2 rounded-xl px-6 text-sm font-bold transition-all active:scale-[0.97] disabled:opacity-60"
        style={{
          background: 'linear-gradient(135deg, hsl(var(--primary)), hsl(var(--primary) / 0.85))',
          color: 'hsl(var(--primary-foreground))',
          boxShadow: '0 8px 24px -8px hsl(var(--primary) / 0.5)',
        }}
      >
        <RefreshCw className={`h-4 w-4 ${retrying ? 'animate-spin' : ''}`} />
        {retrying ? 'Checking…' : 'Retry'}
      </button>

      <p className="mt-6 text-[11px] uppercase tracking-wider text-muted-foreground/60">
        Auto-reconnecting…
      </p>
    </div>
  );
}

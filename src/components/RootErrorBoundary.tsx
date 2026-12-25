import React from 'react';

interface State {
  hasError: boolean;
  message?: string;
}

/**
 * Top-level safety net for the Android Capacitor WebView.
 *
 * On the very first cold-start install, the WebView is JIT-compiling, fonts
 * and route chunks are streaming, and native plugins (AdMob/Billing/Splash)
 * are warming on the bridge. If ANY render throws in that window the user
 * has historically seen a hard process kill ("crashes on first install,
 * fine on second open"). This boundary catches those errors so the app can
 * recover with a single tap instead of force-closing.
 */
export default class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  state: State = { hasError: false };

  static getDerivedStateFromError(err: Error): State {
    return { hasError: true, message: err?.message || 'Unknown error' };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    try {
      // eslint-disable-next-line no-console
      console.error('RootErrorBoundary caught:', error, info?.componentStack);
    } catch {
      /* noop */
    }

    // Auto-recover from stale chunk loads after a rebuild. The HTML doc the
    // browser is holding references a JS hash that no longer exists on the
    // CDN — a single cache-busting reload fixes it. Guard with a session
    // flag so we don't loop if the error is real (e.g. offline).
    const msg = String(error?.message || '');
    const isChunkLoadError =
      /Failed to fetch dynamically imported module/i.test(msg) ||
      /Importing a module script failed/i.test(msg) ||
      /ChunkLoadError/i.test(msg) ||
      /Loading chunk [\w-]+ failed/i.test(msg);
    if (isChunkLoadError) {
      try {
        const KEY = 'algoinsight_chunk_reload_v1';
        if (!sessionStorage.getItem(KEY)) {
          sessionStorage.setItem(KEY, String(Date.now()));
          setTimeout(() => {
            try { window.location.reload(); } catch { /* noop */ }
          }, 50);
        }
      } catch { /* noop */ }
    }
  }

  private handleRetry = () => {
    try {
      sessionStorage.removeItem('algoinsight_splash_shown_v3');
      sessionStorage.removeItem('algoinsight_chunk_reload_v1');
    } catch {
      /* noop */
    }
    try {
      window.location.hash = '/';
    } catch {
      /* noop */
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    // Resolve the user's theme so we never flash a dark screen in light mode
    // (or vice-versa). The theme is stored under the key given in App.tsx;
    // fallback to the OS preference, then light.
    let isDark = false;
    try {
      const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('algoinsight-theme') : null;
      if (stored === 'dark') isDark = true;
      else if (stored === 'light') isDark = false;
      else if (typeof window !== 'undefined' && window.matchMedia) {
        isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      }
    } catch { /* noop */ }

    const bg = isDark ? '#000000' : '#FFFFFF';
    const fg = isDark ? '#E5E7EB' : '#0F172A';
    const muted = isDark ? 'rgba(229,231,235,0.65)' : 'rgba(15,23,42,0.65)';
    const dim = isDark ? 'rgba(229,231,235,0.35)' : 'rgba(15,23,42,0.45)';

    return (
      <div
        style={{
          minHeight: '100dvh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          paddingTop: 'max(24px, env(safe-area-inset-top))',
          paddingBottom: 'max(24px, env(safe-area-inset-bottom))',
          background: bg,
          color: fg,
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          textAlign: 'center',
        }}
      >
        <div
          style={{
            width: 64,
            height: 64,
            borderRadius: 16,
            background:
              'linear-gradient(135deg, rgba(45,212,191,0.22), rgba(20,184,166,0.10))',
            border: '1px solid rgba(45,212,191,0.30)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 20,
            fontSize: 28,
          }}
        >
          ⚡
        </div>
        <h1 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 8px' }}>
          Something went wrong
        </h1>
        <p
          style={{
            fontSize: 14,
            color: muted,
            maxWidth: 320,
            lineHeight: 1.5,
            margin: '0 0 24px',
          }}
        >
          Algo Insight hit an unexpected issue while loading. Tap below to
          restart — this almost always resolves it.
        </p>
        <button
          onClick={this.handleRetry}
          style={{
            minHeight: 48,
            padding: '0 28px',
            borderRadius: 14,
            border: 'none',
            background: 'linear-gradient(135deg, #2DD4BF, #14B8A6)',
            color: '#06241F',
            fontSize: 15,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          Restart App
        </button>
        {this.state.message && (
          <p
            style={{
              marginTop: 24,
              fontSize: 11,
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              color: dim,
              maxWidth: 340,
              wordBreak: 'break-word',
            }}
          >
            {this.state.message}
          </p>
        )}
      </div>
    );
  }
}

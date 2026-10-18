import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import "./i18n"; // Initialise translations (auto-detects from localStorage / navigator).
import { initAdMob, suppressAdsFor, recordAppBackgrounded } from "./lib/adService";
import { initBilling, recoverPendingPurchases } from "./lib/billingService";
import { initAdConfigRemote } from "./services/adConfigRemote";
import { installFetchInterceptor } from "./lib/fetchInterceptor";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { SplashScreen } from "@capacitor/splash-screen";

// Zero-trust update enforcement: install BEFORE any fetch is fired so every
// outbound API call carries x-app-version/x-app-build/x-app-platform headers
// and any 426 Upgrade Required response immediately puts the app into
// mandatory-update mode.
installFetchInterceptor();

// Warm market prices (top movers + USD→INR) while the splash is still up, so
// the dashboard paints real numbers instead of skeletons on every platform.
import("./lib/marketPrefetch").then((m) => m.prefetchMarketData()).catch(() => {});



// Tag <html> so CSS can swap expensive effects for cheap fallbacks on Android/iOS WebView.
// This is THE single biggest perceived-perf win for Capacitor: kills backdrop-blur,
// background-attachment:fixed, universal `*` transitions, and always-on will-change.
if (Capacitor.isNativePlatform()) {
  document.documentElement.classList.add('is-native');
  const platform = Capacitor.getPlatform();
  if (platform === 'android') document.documentElement.classList.add('is-android');
  if (platform === 'ios') document.documentElement.classList.add('is-ios');
}

if (window.location.pathname.startsWith('/admin') && !window.location.hash) {
  window.history.replaceState(null, '', `/#${window.location.pathname}${window.location.search}`);
}

// OAuth can return to /index.html#access_token=... in preview/custom-domain flows.
// Normalize before React Router mounts so HashRouter never treats the token hash
// as a route and leaves the user stuck on the static crawler fallback.
const bootHash = window.location.hash || '';
if (/error=|access_token=|provider_token=|refresh_token=/.test(bootHash)) {
  (window as any).__algoOAuthHash = bootHash;
  try { window.history.replaceState(null, '', '/#/'); } catch {}
}

// Disable console in production on native platforms
if (import.meta.env.PROD && Capacitor.isNativePlatform()) {
  const noop = () => {};
  console.log = noop;
  console.debug = noop;
  console.info = noop;
}

/**
 * Failsafe-only: SplashOverlay owns the precise handoff (paints a static logo,
 * then calls SplashScreen.hide(), then triggers animations). This timeout only
 * fires if React fails to mount within 4s — guarantees the native shield drops.
 */
function installNativeSplashFailsafe() {
  if (!Capacitor.isNativePlatform()) return;
  window.setTimeout(() => {
    SplashScreen.hide({ fadeOutDuration: 200 }).catch((e) =>
      console.error("Splash failsafe hide failed:", e)
    );
  }, 4000);
}

installNativeSplashFailsafe();

/**
 * Tell the iOS watchdog only after React has actually committed content.
 * This deliberately retries because app-target plugins can finish registering
 * a fraction later than the first JavaScript frame on a cold WKWebView launch.
 */
function signalIosContentReady(attempt = 0): void {
  if (Capacitor.getPlatform() !== 'ios') return;
  const root = document.getElementById('root');
  if (!root || root.childElementCount === 0) {
    if (attempt < 20) window.setTimeout(() => signalIosContentReady(attempt + 1), 100);
    return;
  }

  const StartupTrace = registerPlugin<{
    contentReady(): Promise<void>;
  }>('StartupTrace');
  StartupTrace.contentReady().catch(() => {
    if (attempt < 20) window.setTimeout(() => signalIosContentReady(attempt + 1), 100);
  });
}

// Configure native status bar on Android/iOS
async function configureStatusBar() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { StatusBar, Style } = await import("@capacitor/status-bar");
    // Edge-to-edge: WebView paints UNDER the (transparent) status bar.
    // Pages add `pt-[max(0.5rem,env(safe-area-inset-top))]` to clear it.
    // setOverlaysWebView/setBackgroundColor are Android-only — on iOS the
    // WebView is already full-bleed, and calling them would reject and skip
    // the setStyle() below if they shared a try block.
    if (Capacitor.getPlatform() === 'android') {
      try { await StatusBar.setOverlaysWebView({ overlay: true }); } catch {}
      try { await StatusBar.setBackgroundColor({ color: "#00000000" }); } catch {}
    }
    // Status bar glyph color must follow the in-app theme, not the OS.
    const isDark = document.documentElement.classList.contains('dark');
    await StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light });
  } catch (e) {
    // Plugin not available on web — ignore
  }
}

configureStatusBar();

// iOS-only WebView tuning (keyboard resize mode, scroll bounce, swipe-back).
if (Capacitor.getPlatform() === "ios") {
  import("./lib/iosBootstrap").then((m) => m.initIosShell()).catch(() => {});
}

// Initialize billing FIRST (to detect ad-free status), then AdMob.
// COLD-START SAFETY: Both plugins spin up native services (Play Billing
// connection, Google Mobile Ads SDK init, AppOpenAd preload). On low-RAM
// Android devices, doing this concurrently with React mount + route-chunk
// downloads pushed the WebView renderer over the OOM threshold, killing the
// process right after splash on the first few opens. Delaying until the UI is
// idle (~3.5s after boot) gives the renderer headroom and eliminates the
// crash without any user-visible cost (ads/billing aren't needed instantly).
if (Capacitor.isNativePlatform()) {
  // If app opens on auth page, suppress ads for 60s (covers entire login/signup flow)
  const hash = window.location.hash || '';
  if (/\/(auth|login|signup|reset-password)/i.test(hash)) {
    suppressAdsFor(60_000);
  }

  const startMonetization = () => {
    (async () => {
      try {
        await initBilling();
        // iOS StoreKit bridge: drains any transaction that was paid for but not
        // yet credited (app killed mid-verification, offline, etc.).
        try {
          const { initAppleBilling, isAppleStore } = await import("./lib/appleBillingService");
          if (isAppleStore()) await initAppleBilling();
        } catch (e) {
          console.warn("[main] Apple billing init skipped", e);
        }
        // Hydrate the Admin Panel config before enabling any native lifecycle
        // auto-show. This prevents stale defaults from choosing the wrong ad type.
        await initAdConfigRemote();
        await initAdMob();
        // Cold-start App Open ad (native only shows when JS asks).
        // Cold start + resume App Open ads are owned by the native
        // AppOpenAdManager (ProcessLifecycleOwner). JS only warms the cache
        // and pushes ad-free/suppression state.
        const { preloadAppOpenAd } = await import("./lib/adService");
        await preloadAppOpenAd();
        // Warm ONE native ad so the first in-feed slot renders instantly
        // instead of showing a skeleton for a few seconds. Fire-and-forget:
        // it must never gate anything on screen.
        import("./lib/nativeAdService")
          .then(async ({ preloadNativeAd, getNativeAdUnits }) => {
            // Per-platform units — the Android id never fills on iOS.
            const { prod: unit, test } = getNativeAdUnits();
            // Two warm ads: the home feed slot and the first detail-page slot.
            // The native cache is placement-agnostic (same ad unit), so the
            // second one covers whichever screen the user opens first.
            await preloadNativeAd(unit, "home", test);
            await preloadNativeAd(unit, "stock_detail", test);
          })
          .catch(() => {});
      } catch (e) {
        console.warn('Monetization init error (ignored):', e);
      }
    })();
  };
  const ric: (cb: () => void, opts?: { timeout: number }) => number =
    (window as any).requestIdleCallback ||
    ((cb: () => void) => window.setTimeout(cb, 3500));
  // Hard-floor 3.5s so we never race the cold-start render even if idle fires early.
  window.setTimeout(() => ric(startMonetization, { timeout: 4000 }), 3500);
} else {
  // Web (admin panel + browser preview): still sync ad config so admin edits push to Supabase.
  initAdConfigRemote().catch(() => {});
}



// Resume handling: the native AppOpenAd plugin shows the resume ad on its own.
// We must NOT also fire a JS-side resume interstitial here, or two fullscreen
// ads play back-to-back (app-open ad immediately followed by an interstitial).
//
// COLD-START SAFETY: register the appStateChange listener AFTER the first
// idle window. Registering native plugin listeners synchronously during
// boot has been observed to deadlock the WebView bridge on low-RAM Android
// when the app starts on the login page (no warm session, no warm cache).
if (Capacitor.isNativePlatform()) {
  const registerAppListener = () => {
    import("@capacitor/app").then(({ App: CapApp }) => {
      try {
        CapApp.addListener("appStateChange", ({ isActive }) => {
          try {
            if (isActive) {
              recoverPendingPurchases().catch(() => {});
              // Re-sync ad-free entitlement on resume so Pro/Trader users
              // don't see the native AppOpenAd after upgrading. The native
              // resume ad is shown by AppOpenAd plugin which only checks the
              // cached `adFree` flag; we must push the latest value every time
              // the app comes back to the foreground.
              import("./lib/billingService").then(({ refreshAdFreeEntitlementFromBackend }) =>
                refreshAdFreeEntitlementFromBackend()
              )
                .then(() => import("./lib/adService"))
                .then(({ syncNativeAppOpenSuppression }) => syncNativeAppOpenSuppression())
                .then(() => import("./lib/adService"))
                // Background → foreground: run the configured resume ad
                // (App Open or interstitial, per Admin Panel). The router
                // de-dupes rapid lifecycle callbacks internally.
                .then(({ showResumeAd }) => showResumeAd())
                .catch(() => {});
            } else {
              recordAppBackgrounded();
            }
          } catch (e) {
            console.warn('appStateChange handler error (ignored):', e);
          }
        });
      } catch (e) {
        console.warn('addListener(appStateChange) failed (ignored):', e);
      }
    }).catch(() => {});
  };
  const ric: (cb: () => void, opts?: { timeout: number }) => number =
    (window as any).requestIdleCallback ||
    ((cb: () => void) => window.setTimeout(cb, 1500));
  window.setTimeout(() => ric(registerAppListener, { timeout: 3000 }), 1500);
}

// Auto-reload on stale chunk errors (after Vite rebuilds)
const reloadOnStaleChunk = (msg: string) => {
  if (/Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(msg)) {
    const key = '__staleChunkReloadedAt';
    const nativeKey = '__nativeStaleChunkReloadDone';
    const last = Number(sessionStorage.getItem(key) || 0);
    const nativeAlreadyReloaded = Capacitor.isNativePlatform() && sessionStorage.getItem(nativeKey) === '1';
    if (!nativeAlreadyReloaded && Date.now() - last > 10 * 60_000) {
      sessionStorage.setItem(key, String(Date.now()));
      if (Capacitor.isNativePlatform()) sessionStorage.setItem(nativeKey, '1');
      window.location.reload();
    }
  }
};

window.addEventListener('vite:preloadError', () => reloadOnStaleChunk('Failed to fetch dynamically imported module'));
window.addEventListener('error', (e) => reloadOnStaleChunk(e.message || ''));
window.addEventListener('unhandledrejection', (e) => {
  const msg = (e.reason && (e.reason.message || String(e.reason))) || '';
  reloadOnStaleChunk(msg);
});

import RootErrorBoundary from "./components/RootErrorBoundary";
import { HelmetProvider } from "react-helmet-async";

// COLD-START SAFETY (Android): swallow unhandled promise rejections so a
// single rejected native-bridge call (AdMob/Billing/Splash/etc.) during the
// boot window can't crash the WebView before React even commits. The
// reload-on-stale-chunk handler above still runs first.
window.addEventListener('unhandledrejection', (e) => {
  try { e.preventDefault(); } catch { /* noop */ }
  // eslint-disable-next-line no-console
  console.warn('Unhandled rejection (suppressed):', (e as any)?.reason);
});

// ────────────────────────────────────────────────────────────────
// Programmatic SEO shell — web-only. When a visitor lands on any
// pSEO path (/stocks/*, /crypto-asset/*, /indices/*, /etf/*,
// /sector/*, /exchange/*, /market/*, /indicator/*, /strategy/*,
// /compare/*, /learn), mount a lightweight BrowserRouter with
// public landing pages instead of the full HashRouter app. The
// native Capacitor build never satisfies this branch.
// ────────────────────────────────────────────────────────────────
async function boot() {
  let Tree: any = App;
  try {
    let isSeo = false;
    // Compile-time guard: native releases must not even emit the public SEO
    // shell's chunks. A runtime Capacitor check alone still bundles them.
    if (!__NATIVE_BUILD__) {
      const { shouldMountSeoShell } = await import("./lib/seo/seoConfig");
      const forceApp = new URLSearchParams(window.location.search).get('app') === '1';
      isSeo = !Capacitor.isNativePlatform() && !forceApp &&
        shouldMountSeoShell(window.location.pathname, window.location.hash);
      if (isSeo) Tree = (await import("./pages/seo/SeoShellApp")).default;
    }

    // Remote asset catalog (crypto pairs / commodities) — background refresh so
    // newly added assets appear without an app update.
    if (!isSeo) {
      void import("./lib/assetCatalog").then(m => m.initAssetCatalog()).catch(() => {});
    }

  } catch (e) {
    // A failed dynamic import during cold start must never leave a blank
    // screen — fall back to the main app tree.
    console.warn("boot(): falling back to main app tree", e);
    Tree = App;
  }

  const root = document.getElementById("root");
  if (!root) throw new Error('App root element is missing');

  createRoot(root).render(
    <RootErrorBoundary>
      <HelmetProvider>
        <Tree />
      </HelmetProvider>
    </RootErrorBoundary>
  );

  // Do not hide the static fallback or disarm native recovery until React has
  // committed at least one real element to #root.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (root.childElementCount === 0) return;
    document.body.classList.add('react-mounted');
    document.getElementById('crawler-home')?.remove();
    signalIosContentReady();
  }));
}
boot().catch((e) => {
  console.error("boot() failed", e);
  try {
    const root = document.getElementById("root");
    if (!root) throw new Error('App root element is missing');
    createRoot(root).render(
      <RootErrorBoundary>
        <HelmetProvider>
          <App />
        </HelmetProvider>
      </RootErrorBoundary>
    );
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (root.childElementCount === 0) return;
      document.body.classList.add('react-mounted');
      document.getElementById('crawler-home')?.remove();
      signalIosContentReady();
    }));
  } catch {
    // Last-resort visible recovery. Never remove the splash just to expose an
    // empty WebView; keep a usable restart action on screen instead.
    const splash = document.getElementById("boot-splash");
    if (splash) {
      splash.innerHTML = '<div style="font:600 16px system-ui;text-align:center;padding:24px">AlgoInsight could not start.<br><button onclick="location.reload()" style="margin-top:18px;min-height:44px;padding:0 22px;border:0;border-radius:8px;background:#16B8A6;color:#0B1220;font-weight:700">Restart App</button></div>';
    }
  }
});



import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { initAdMob, showResumeInterstitialAd, suppressAdsFor, recordAppBackgrounded } from "./lib/adService";
import { initBilling, recoverPendingPurchases } from "./lib/billingService";
import { Capacitor } from "@capacitor/core";
import { SplashScreen } from "@capacitor/splash-screen";

if (window.location.pathname.startsWith('/admin') && !window.location.hash) {
  window.history.replaceState(null, '', `/#${window.location.pathname}${window.location.search}`);
}

// Disable console in production on native platforms
if (import.meta.env.PROD && Capacitor.isNativePlatform()) {
  const noop = () => {};
  console.log = noop;
  console.debug = noop;
  console.info = noop;
}

function installNativeSplashFailsafe() {
  if (!Capacitor.isNativePlatform()) return;

  let isHidden = false;
  const hideSplash = async (source: string) => {
    if (isHidden) return;

    try {
      await SplashScreen.hide({ fadeOutDuration: 200 });
      isHidden = true;
    } catch (error) {
      console.error(`Failed to hide splash screen (${source}):`, error);
    }
  };

  window.requestAnimationFrame(() => {
    hideSplash("first-paint");
  });

  window.setTimeout(() => {
    hideSplash("failsafe-timeout");
  }, 3000);
}

installNativeSplashFailsafe();

// Configure native status bar on Android/iOS
async function configureStatusBar() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { StatusBar, Style } = await import("@capacitor/status-bar");
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setBackgroundColor({ color: "#0B0F1A" });
    await StatusBar.setStyle({ style: Style.Dark });
  } catch (e) {
    // Plugin not available on web — ignore
  }
}

configureStatusBar();

// Initialize billing FIRST (to detect ad-free status), then AdMob
if (Capacitor.isNativePlatform()) {
  // If app opens on auth page, suppress ads for 60s (covers entire login/signup flow)
  const hash = window.location.hash || '';
  if (/\/(auth|login|signup|reset-password)/i.test(hash)) {
    suppressAdsFor(60_000);
  }

  setTimeout(async () => {
    try {
      await initBilling();
      await initAdMob();
    } catch (e) {
      console.warn('Monetization init error (ignored):', e);
    }
  }, 0);
}

// Show interstitial whenever the app returns to foreground.
if (Capacitor.isNativePlatform()) {
  import("@capacitor/app").then(({ App: CapApp }) => {
    CapApp.addListener("appStateChange", ({ isActive }) => {
      if (isActive) {
        recoverPendingPurchases().catch(() => {});
        showResumeInterstitialAd().catch(() => {});
      } else {
        recordAppBackgrounded();
      }
    });
  }).catch(() => {});
}

// Auto-reload on stale chunk errors (after Vite rebuilds)
const reloadOnStaleChunk = (msg: string) => {
  if (/Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(msg)) {
    const key = '__staleChunkReloadedAt';
    const last = Number(sessionStorage.getItem(key) || 0);
    if (Date.now() - last > 10_000) {
      sessionStorage.setItem(key, String(Date.now()));
      window.location.reload();
    }
  }
};

window.addEventListener('vite:preloadError', () => window.location.reload());
window.addEventListener('error', (e) => reloadOnStaleChunk(e.message || ''));
window.addEventListener('unhandledrejection', (e) => {
  const msg = (e.reason && (e.reason.message || String(e.reason))) || '';
  reloadOnStaleChunk(msg);
});

createRoot(document.getElementById("root")!).render(<App />);

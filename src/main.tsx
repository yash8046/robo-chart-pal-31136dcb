import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { initAdMob, showAppOpenAd } from "./lib/adService";
import { initBilling } from "./lib/billingService";
import { initAnalytics } from "./lib/analytics";
import { Capacitor } from "@capacitor/core";

// Disable console in production on native platforms
if (import.meta.env.PROD && Capacitor.isNativePlatform()) {
  const noop = () => {};
  console.log = noop;
  console.debug = noop;
  console.info = noop;
}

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

// Initialize Firebase Analytics — never blocks startup
initAnalytics().catch((e) => console.warn('Analytics init error (ignored):', e));

// Initialize billing FIRST (to detect ad-free status), then AdMob
if (Capacitor.isNativePlatform()) {
  setTimeout(async () => {
    try {
      // 1. Init billing — determines if user is ad-free
      await initBilling();
      // 2. Init AdMob — skips if user has ₹499 plan
      await initAdMob();
      // 3. Show startup interstitial ad (after content loads, AdMob policy compliant)
      setTimeout(() => {
        showAppOpenAd().catch(() => {});
      }, 2000);
    } catch (e) {
      console.warn('Monetization init error (ignored):', e);
    }
  }, 3500);
}

// Handle app resume — show app-open ad on foreground return.
// The 30s cooldown inside showAppOpenAd() + isAnyAdShowing guard prevents loops
// caused by `isActive=true` firing right after an ad dismissal.
if (Capacitor.isNativePlatform()) {
  import("@capacitor/app").then(({ App: CapApp }) => {
    CapApp.addListener("appStateChange", ({ isActive }) => {
      if (isActive) {
        showAppOpenAd().catch(() => {});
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

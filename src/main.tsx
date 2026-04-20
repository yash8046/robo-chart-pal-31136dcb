import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { initAdMob, showAppOpenAd } from "./lib/adService";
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
    // Push WebView below the system status bar — no overlap
    await StatusBar.setOverlaysWebView({ overlay: false });
    // Dark background to match app theme
    await StatusBar.setBackgroundColor({ color: "#0B0F1A" });
    // Light icons on dark background
    await StatusBar.setStyle({ style: Style.Dark });
  } catch (e) {
    // Plugin not available on web — ignore
  }
}

configureStatusBar();

// Initialize Firebase Analytics — never blocks startup
initAnalytics().catch((e) => console.warn('Analytics init error (ignored):', e));

// Initialize AdMob on native platforms — wrapped to NEVER crash the app
if (Capacitor.isNativePlatform()) {
  // Defer until after first paint so a failure can't block startup
  setTimeout(() => {
    initAdMob().catch((e) => console.warn('AdMob init error (ignored):', e));
    // Skip app-open ad for now — it was the most likely crash trigger on cold start
  }, 3500);
}

// Auto-reload on stale chunk errors (after Vite rebuilds)
const reloadOnStaleChunk = (msg: string) => {
  if (/Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(msg)) {
    // Guard against reload loops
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

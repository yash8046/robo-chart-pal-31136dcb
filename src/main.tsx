import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { Capacitor } from "@capacitor/core";
import { SplashScreen } from "@capacitor/splash-screen";

if (window.location.pathname.startsWith("/admin") && !window.location.hash) {
  window.history.replaceState(null, "", `/#${window.location.pathname}${window.location.search}`);
}

// Disable console in production on native platforms (no other JS work here —
// every byte counts toward time-to-first-paint of the splash screen).
if (import.meta.env.PROD && Capacitor.isNativePlatform()) {
  const noop = () => {};
  console.log = noop;
  console.debug = noop;
  console.info = noop;
}

/**
 * Failsafe ONLY: SplashScreen.tsx owns the precise handoff (hides the native
 * shield on the first painted frame). This timeout exists solely for the
 * pathological case where React fails to mount within 4s.
 */
if (Capacitor.isNativePlatform()) {
  window.setTimeout(() => {
    SplashScreen.hide({ fadeOutDuration: 200 }).catch(() => {});
  }, 4000);
}

// Auto-reload on stale chunk errors (after Vite rebuilds). Cheap listeners.
const reloadOnStaleChunk = (msg: string) => {
  if (
    /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(
      msg
    )
  ) {
    const key = "__staleChunkReloadedAt";
    const last = Number(sessionStorage.getItem(key) || 0);
    if (Date.now() - last > 10_000) {
      sessionStorage.setItem(key, String(Date.now()));
      window.location.reload();
    }
  }
};

window.addEventListener("vite:preloadError", () => window.location.reload());
window.addEventListener("error", (e) => reloadOnStaleChunk(e.message || ""));
window.addEventListener("unhandledrejection", (e) => {
  const msg = (e.reason && (e.reason.message || String(e.reason))) || "";
  reloadOnStaleChunk(msg);
});

createRoot(document.getElementById("root")!).render(<App />);

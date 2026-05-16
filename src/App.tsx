import { lazy, Suspense, useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { SplashScreen as CapacitorSplashScreen } from "@capacitor/splash-screen";
import SplashScreen from "./components/SplashScreen";

/**
 * "Splash-Only" boot architecture.
 *
 * App.tsx is intentionally tiny: it imports the splash screen synchronously
 * (so the very first frame paints instantly against a near-zero JS payload)
 * and lazy-loads the entire main application as a separate chunk that
 * downloads in the background while the splash plays.
 */
const MainApp = lazy(async () => {
  try {
    return await import("./MainApp");
  } catch (err: any) {
    // Chunk fetch failed (slow Android WebView, stale hash, offline). Force a
    // one-time reload so the splash doesn't hang forever.
    const KEY = "__mainapp_reload_at__";
    const last = Number(sessionStorage.getItem(KEY) || 0);
    if (typeof window !== "undefined" && Date.now() - last > 10_000) {
      sessionStorage.setItem(KEY, String(Date.now()));
      window.location.reload();
      return new Promise(() => ({})) as any;
    }
    throw err;
  }
});

/**
 * Fires the "app-ready" signal as soon as the MainApp chunk has loaded and
 * React commits this sibling — BEFORE any heavy provider tree mounts. This
 * guarantees the splash always dismisses even if a provider deep inside
 * MainApp stalls or throws on a slow Android WebView.
 */
const NotifyReady = () => {
  useEffect(() => {
    (window as any).__algoinsightReady__ = true;
    window.dispatchEvent(new Event("algoinsight:app-ready"));
  }, []);
  return null;
};

const hideSplash = async () => {
  try {
    if (Capacitor.isNativePlatform()) {
      await CapacitorSplashScreen.hide({ fadeOutDuration: 200 });
    }
  } catch (error) {
    console.error("Capacitor Splash Screen Error:", error);
  }
};

const App = () => {
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    let isHidden = false;

    const forceHideSplash = async () => {
      if (isHidden) return;
      try {
        await hideSplash();
      } finally {
        isHidden = true;
        (window as any).__algoinsightReady__ = true;
        window.dispatchEvent(new Event("algoinsight:app-ready"));
        setIsReady(true);
      }
    };

    requestAnimationFrame(() => {
      forceHideSplash();
    });

    const timeout = window.setTimeout(() => {
      forceHideSplash();
    }, 2500);

    return () => window.clearTimeout(timeout);
  }, []);

  return (
    <>
      {!isReady && <SplashScreen />}
      <Suspense fallback={null}>
        <NotifyReady />
        <MainApp />
      </Suspense>
    </>
  );
};

export default App;

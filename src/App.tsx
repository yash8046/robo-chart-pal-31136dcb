import { lazy, Suspense, useEffect } from "react";
import SplashScreen from "./components/SplashScreen";

/**
 * "Splash-Only" boot architecture.
 *
 * App.tsx is intentionally tiny: it imports the splash screen synchronously
 * (so the very first frame paints instantly against a near-zero JS payload)
 * and lazy-loads the entire main application as a separate chunk that
 * downloads in the background while the splash plays.
 */
const MainApp = lazy(() => import("./MainApp"));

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

const App = () => (
  <>
    <SplashScreen />
    <Suspense fallback={null}>
      <NotifyReady />
      <MainApp />
    </Suspense>
  </>
);

export default App;

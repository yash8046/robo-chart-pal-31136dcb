import { lazy, Suspense } from "react";
import SplashScreen from "./components/SplashScreen";

/**
 * "Splash-Only" boot architecture.
 *
 * App.tsx is intentionally tiny: it imports the splash screen synchronously
 * (so the very first frame paints instantly against a near-zero JS payload)
 * and lazy-loads the entire main application as a separate chunk that
 * downloads in the background while the splash plays.
 *
 * Do NOT add heavy imports here — every byte added pushes back the moment
 * the user sees the first painted pixel on a cold start.
 */
const MainApp = lazy(() => import("./MainApp"));

const App = () => (
  <>
    <SplashScreen />
    <Suspense fallback={null}>
      <MainApp />
    </Suspense>
  </>
);

export default App;

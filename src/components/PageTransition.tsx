import { ReactNode } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useLocation } from "react-router-dom";
import { Capacitor } from "@capacitor/core";

/**
 * Page transition wrapper.
 *
 * WEB: Premium cross-fade with micro-scale (Apple spring-out curve).
 *
 * NATIVE (Android/iOS WebView): Transitions are DISABLED. Reasoning:
 *  - `AnimatePresence mode="popLayout"` keeps BOTH the outgoing and incoming
 *    route mounted simultaneously during the exit animation. On Android
 *    System WebView this doubles render work at the exact moment the user
 *    expects feedback, producing the "delayed tab response" the user reports.
 *  - WebView's compositor cannot animate opacity+transform cheaply when the
 *    subtree contains charts/tables (common on this app's screens).
 *  - YouTube/Twitter/Instagram apps also use instant tab swaps, not cross-fades.
 *  Result: tab tap → new screen on the very next frame.
 */
const IS_NATIVE = Capacitor.isNativePlatform();

export default function PageTransition({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();

  if (IS_NATIVE) {
    // Premium-but-safe: incoming-only fade + 4px rise. No AnimatePresence,
    // no exit anim → outgoing route unmounts instantly (zero double-mount cost,
    // which was the source of the previous tap-delay regression).
    // Pure opacity + transform → composited on the GPU, ~140ms, single frame budget.
    // `key={pathname}` remounts the wrapper so the CSS animation re-fires on every route.
    return (
      <div
        key={pathname}
        className="native-page-enter"
        style={{
          position: "relative",
          width: "100%",
          height: "100%",
          flex: "1 1 auto",
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          background: "hsl(var(--background))",
        }}
      >
        {children}
      </div>
    );
  }

  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        flex: "1 1 auto",
        minHeight: 0,
        background: "hsl(var(--background))",
      }}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={pathname}
          initial={{ opacity: 0, scale: 0.985 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 1.008 }}
          transition={{
            opacity: { duration: 0.2, ease: [0.32, 0.72, 0, 1] },
            scale: { duration: 0.24, ease: [0.32, 0.72, 0, 1] },
          }}
          onAnimationStart={(e: any) => {
            if (e?.currentTarget?.style) e.currentTarget.style.willChange = "transform, opacity";
          }}
          onAnimationComplete={(_, info?: any) => {
            const el = (info?.currentTarget ?? null) as HTMLElement | null;
            if (el) el.style.willChange = "auto";
          }}
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            transformOrigin: "center top",
            backfaceVisibility: "hidden",
          }}
        >
          {children}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

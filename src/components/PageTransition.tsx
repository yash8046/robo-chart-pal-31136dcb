import { ReactNode } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useLocation } from "react-router-dom";

/**
 * Premium native-feel page transition.
 *
 * Design choices:
 *  - Cross-fade with a micro-scale (0.985 → 1) instead of a slide. Slides
 *    visually expose chunk-load gaps (the "abrupt pop" feel on first nav);
 *    a fade with subtle scale reads as instant *and* premium, matching
 *    iOS modal / Robinhood / Cash App navigation.
 *  - 200ms in, 160ms out with cubic-bezier(0.32, 0.72, 0, 1) — Apple's
 *    "spring-out" curve. Fast enough to feel snappy on Android WebView,
 *    slow enough to read as motion.
 *  - Only `opacity` + `transform` animate → composited, zero layout cost.
 *  - `mode="popLayout"` lets the outgoing page detach from layout so the
 *    incoming page can take its place without a reflow flash.
 *  - `willChange` is set ONLY during the active transition window via
 *    onAnimationStart/Complete to avoid permanent compositor layers.
 */
export default function PageTransition({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();

  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        flex: "1 1 auto",
        minHeight: 0,
        // Stabilize background to prevent any white/black flash between routes.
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
            // Clear will-change after the animation settles to release the GPU layer.
            const el = (info?.currentTarget ?? null) as HTMLElement | null;
            if (el) el.style.willChange = "auto";
          }}
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            transformOrigin: "center top",
            // Hint the compositor to use its own layer for this subtree.
            backfaceVisibility: "hidden",
          }}
        >
          {children}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

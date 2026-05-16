import { ReactNode } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useLocation } from "react-router-dom";

/**
 * Snappy, GPU-accelerated page transition wrapper.
 *
 * Only animates `transform` (translateX) and `opacity` — the two properties
 * the compositor can run on the GPU without triggering layout. Durations are
 * kept under 200ms to feel like a native iOS/Android navigation push.
 *
 * The wrapping element uses `display: contents` so it does not interfere with
 * the page's own flex/grid/h-[100dvh] layout. `willChange` hints the browser
 * to promote the page subtree to its own compositor layer.
 */
export default function PageTransition({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={pathname}
        initial={{ opacity: 0, x: 12 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: -8 }}
        transition={{ duration: 0.18, ease: "easeOut" }}
        style={{
          willChange: "transform, opacity",
          width: "100%",
          height: "100%",
          minHeight: 0,
        }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

import { ReactNode } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useLocation } from "react-router-dom";

/**
 * Native-feel page transition: a smooth slide + fade between routes.
 *
 * Only animates `transform` (translateX) and `opacity` — both run on the
 * compositor with no layout cost. Timing (260ms, cubic-bezier(0.22, 1, 0.36, 1))
 * matches the iOS/Android navigation push curve: fast start, gentle settle.
 *
 * Wrapper is `position: relative` with `overflow: hidden` so the outgoing
 * page can slide off without showing a scrollbar or pushing the layout.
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
        overflow: "hidden",
      }}
    >
      <AnimatePresence mode="sync" initial={false}>
        <motion.div
          key={pathname}
          initial={{ opacity: 0, x: "4%" }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: "-3%" }}
          transition={{
            duration: 0.26,
            ease: [0.22, 1, 0.36, 1],
          }}
          style={{
            position: "absolute",
            inset: 0,
            willChange: "transform, opacity",
            display: "flex",
            flexDirection: "column",
          }}
        >
          {children}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

import { ReactNode } from "react";
import { useLocation } from "react-router-dom";

/**
 * Page transition wrapper — UNIFIED implementation for web + native.
 *
 * Previous design used framer-motion's `<AnimatePresence>` on web to cross-fade
 * between routes. That kept BOTH the outgoing and incoming routes mounted in
 * normal flow during the exit animation, which (with `position: relative`)
 * produced a visible "two stacked pages" bug on every navigation — and worse,
 * could persist if the exit animation was interrupted by Suspense / lazy load
 * boundaries firing mid-transition.
 *
 * Fix: drop AnimatePresence entirely. Use the same instant-unmount + CSS
 * fade-in approach that was already proven safe on native. `key={pathname}`
 * remounts the wrapper so the CSS enter animation re-fires per route. Zero
 * chance of double-mount because the outgoing tree is unmounted synchronously
 * before the incoming tree mounts.
 */
export default function PageTransition({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();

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

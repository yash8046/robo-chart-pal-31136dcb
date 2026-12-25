import { ReactNode, useEffect, useRef, useState } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { pageMotion } from "@/lib/pageMotion";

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
  const type = useNavigationType();
  // Pull to refresh mounts the page again, so sections that load their own data ask for it anew.
  const [refreshes, setRefreshes] = useState(0);
  useEffect(() => {
    const refresh = () => setRefreshes(n => n + 1);
    window.addEventListener('algo:pull-refresh', refresh);
    return () => window.removeEventListener('algo:pull-refresh', refresh);
  }, []);
  // The direction is decided once per screen; a later render of the same screen must not change it.
  const key = `${pathname}:${refreshes}`;
  const shown = useRef({ key: "", pathname: null as string | null, motion: "none" });
  if (shown.current.key !== key) shown.current = { key, pathname, motion: pageMotion(shown.current.pathname, pathname, type) };
  const { motion } = shown.current;

  return (
    <div
      key={key}
      className={motion === "none" ? undefined : `page-${motion}`}
      style={{
        position: "relative",
        isolation: "isolate",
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

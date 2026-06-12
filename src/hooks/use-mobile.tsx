import * as React from "react";

const MOBILE_BREAKPOINT = 1024;

/**
 * Synchronously reads the current viewport width so the very first render
 * already has the correct mobile/desktop value. Previously the hook started
 * as `undefined` (treated as desktop), then flipped after `useEffect` — that
 * one-frame swap was the "device confusion" thrash on Capacitor cold start.
 */
function readIsMobile(): boolean {
  if (typeof window === "undefined") return true; // SSR / boot fallback → mobile-first
  return window.innerWidth < MOBILE_BREAKPOINT;
}

export function useIsMobile() {
  const [isMobile, setIsMobile] = React.useState<boolean>(readIsMobile);

  React.useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`);
    const onChange = () => setIsMobile(window.innerWidth < MOBILE_BREAKPOINT);
    mql.addEventListener("change", onChange);
    // Re-sync once in case the WebView reported a stale width during boot.
    onChange();
    return () => mql.removeEventListener("change", onChange);
  }, []);

  return isMobile;
}

import { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * Ultra-lightweight splash screen for the "Splash-Only" boot architecture.
 *
 * - Zero external UI libs (no framer-motion, no context). Pure inline styles
 *   and CSS keyframes so the chunk required to render this is essentially
 *   only React + this file.
 * - Hides the Capacitor native splash on first commit, then plays the
 *   animation while MainApp.tsx is fetched in the background.
 * - Self-dismisses when the `algoinsight:app-ready` window event fires
 *   (dispatched by MainApp on mount) AND a minimum visible time has elapsed.
 * - Hard safety cap so we never trap the user.
 */

const SESSION_KEY = "algoinsight_splash_shown_v3";
const MIN_VISIBLE_MS = 900;
const MAX_VISIBLE_MS = 7000;
const READY_EVENT = "algoinsight:app-ready";

const PALETTES = {
  dark: {
    bg:
      "radial-gradient(circle at 50% 35%, rgba(45,212,191,0.22) 0%, rgba(45,212,191,0) 55%)," +
      "radial-gradient(circle at 50% 78%, rgba(20,184,166,0.10) 0%, rgba(20,184,166,0) 60%)," +
      "#111827",
    grid: "rgba(255,255,255,0.06)",
    teal: "#2DD4BF",
    tealDeep: "#14B8A6",
    haloA: "rgba(45,212,191,0.40)",
    haloB: "rgba(45,212,191,0.08)",
    tileBg: "linear-gradient(135deg, rgba(45,212,191,0.22), rgba(20,184,166,0.10))",
    tileBorder: "rgba(45,212,191,0.30)",
    title: "#FFFFFF",
    subtitle: "rgba(255,255,255,0.45)",
    caption: "rgba(255,255,255,0.40)",
    progressTrack: "rgba(255,255,255,0.08)",
  },
  light: {
    bg:
      "radial-gradient(circle at 50% 35%, rgba(20,184,166,0.20) 0%, rgba(20,184,166,0) 55%)," +
      "radial-gradient(circle at 50% 78%, rgba(45,212,191,0.10) 0%, rgba(45,212,191,0) 60%)," +
      "#F4F7FB",
    grid: "rgba(15,23,42,0.06)",
    teal: "#14B8A6",
    tealDeep: "#0D9488",
    haloA: "rgba(20,184,166,0.30)",
    haloB: "rgba(20,184,166,0.06)",
    tileBg: "linear-gradient(135deg, rgba(20,184,166,0.18), rgba(45,212,191,0.08))",
    tileBorder: "rgba(20,184,166,0.35)",
    title: "#0F172A",
    subtitle: "rgba(15,23,42,0.55)",
    caption: "rgba(15,23,42,0.50)",
    progressTrack: "rgba(15,23,42,0.08)",
  },
} as const;

type Mode = keyof typeof PALETTES;
function readThemeMode(): Mode {
  try {
    return localStorage.getItem("algoinsight-theme") === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

const KEYFRAMES = `
@keyframes ai-fade-out { from { opacity: 1 } to { opacity: 0 } }
@keyframes ai-logo-in {
  from { opacity: 0; transform: scale(0.78) translateY(6px); }
  to   { opacity: 1; transform: scale(1) translateY(0); }
}
@keyframes ai-halo {
  0%, 100% { opacity: 0.45; transform: scale(1.1); }
  50%      { opacity: 0.7;  transform: scale(1.25); }
}
@keyframes ai-progress {
  0%   { transform: translateX(-100%); }
  100% { transform: translateX(120%); }
}
@keyframes ai-glow {
  0%, 100% { box-shadow: 0 0 24px var(--ai-halo-b); }
  50%      { box-shadow: 0 0 56px var(--ai-halo-a); }
}
`;

export default function SplashScreen() {
  const [show, setShow] = useState(() => {
    if (typeof window === "undefined") return false;
    return !sessionStorage.getItem(SESSION_KEY);
  });
  const [closing, setClosing] = useState(false);
  const [mode] = useState<Mode>(() => readThemeMode());
  const C = PALETTES[mode];
  const mountedAt = useRef(Date.now());

  // Drop the Capacitor native splash on the first painted frame. Dynamic
  // import so the web build doesn't pull the plugin into the splash chunk.
  const hideDone = useRef(false);
  useLayoutEffect(() => {
    if (hideDone.current) return;
    hideDone.current = true;
    requestAnimationFrame(async () => {
      try {
        const { Capacitor } = await import("@capacitor/core");
        if (!Capacitor.isNativePlatform()) return;
        const { SplashScreen: CapSplash } = await import("@capacitor/splash-screen");
        await CapSplash.hide({ fadeOutDuration: 200 });
      } catch {
        /* plugin unavailable on web — ignore */
      }
    });
  }, []);

  // Tear down the inline #boot-splash from index.html once React mounted.
  useEffect(() => {
    const boot = document.getElementById("boot-splash");
    if (!boot) return;
    boot.classList.add("hide");
    const t = setTimeout(() => boot.remove(), 360);
    return () => clearTimeout(t);
  }, []);

  // Dismiss when MainApp signals ready (or safety cap fires).
  useEffect(() => {
    if (!show) return;
    let appReady = false;
    let dismissTimer: number | undefined;

    const tryDismiss = () => {
      const elapsed = Date.now() - mountedAt.current;
      const remaining = Math.max(0, MIN_VISIBLE_MS - elapsed);
      if (dismissTimer) clearTimeout(dismissTimer);
      dismissTimer = window.setTimeout(() => {
        setClosing(true);
        sessionStorage.setItem(SESSION_KEY, "1");
        window.setTimeout(() => setShow(false), 360);
      }, remaining);
    };

    const onReady = () => {
      if (appReady) return;
      appReady = true;
      tryDismiss();
    };

    window.addEventListener(READY_EVENT, onReady);

    // If MainApp already mounted before this effect ran (race), the event
    // would be missed; check a global flag too.
    if ((window as any).__algoinsightReady__) onReady();

    const safety = window.setTimeout(() => {
      onReady();
    }, MAX_VISIBLE_MS);

    return () => {
      window.removeEventListener(READY_EVENT, onReady);
      if (dismissTimer) clearTimeout(dismissTimer);
      clearTimeout(safety);
    };
  }, [show]);

  if (!show) return null;

  return (
    <div
      aria-hidden
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 2147483647,
        background: C.bg,
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        animation: closing ? "ai-fade-out 360ms ease-out forwards" : undefined,
        // CSS vars consumed by keyframes
        ["--ai-halo-a" as any]: C.haloA,
        ["--ai-halo-b" as any]: C.haloB,
      }}
    >
      <style>{KEYFRAMES}</style>

      {/* Grid backdrop — pure CSS */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
          opacity: 0.18,
          backgroundImage:
            `linear-gradient(${C.grid} 1px, transparent 1px),` +
            `linear-gradient(90deg, ${C.grid} 1px, transparent 1px)`,
          backgroundSize: "40px 40px",
          WebkitMaskImage: "radial-gradient(ellipse at center, #000 30%, transparent 75%)",
          maskImage: "radial-gradient(ellipse at center, #000 30%, transparent 75%)",
        }}
      />

      {/* Halo */}
      <div
        style={{
          position: "absolute",
          width: 320,
          height: 320,
          borderRadius: "50%",
          pointerEvents: "none",
          background: `radial-gradient(circle, ${C.haloA} 0%, ${C.haloB} 45%, transparent 70%)`,
          filter: "blur(28px)",
          animation: "ai-halo 1.8s ease-in-out infinite",
          willChange: "transform, opacity",
        }}
      />

      {/* Logo */}
      <div
        style={{
          position: "relative",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 16,
          animation: "ai-logo-in 650ms cubic-bezier(0.16, 1, 0.3, 1) both",
        }}
      >
        <div
          style={{
            padding: 20,
            borderRadius: 22,
            border: `1px solid ${C.tileBorder}`,
            background: C.tileBg,
            backdropFilter: "blur(16px)",
            WebkitBackdropFilter: "blur(16px)",
            animation: "ai-glow 1.8s ease-in-out infinite",
            willChange: "box-shadow",
          }}
        >
          {/* Inline SVG bolt — no lucide-react dep */}
          <svg
            width="56"
            height="56"
            viewBox="0 0 24 24"
            fill="none"
            stroke={C.teal}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ filter: `drop-shadow(0 0 10px ${C.teal})` }}
          >
            <path d="M13 2 L3 14 H12 L11 22 L21 10 H12 L13 2 Z" />
          </svg>
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
          <span
            style={{
              fontSize: 26,
              fontWeight: 700,
              letterSpacing: "-0.02em",
              fontFamily: "Poppins, system-ui, sans-serif",
              color: C.title,
            }}
          >
            Algo<span style={{ color: C.teal }}>Insight</span>
          </span>
          <span
            style={{
              fontSize: 10.5,
              textTransform: "uppercase",
              letterSpacing: "0.28em",
              color: C.subtitle,
            }}
          >
            AI Market Analysis
          </span>
        </div>
      </div>

      {/* Indeterminate progress strip */}
      <div
        style={{
          position: "absolute",
          bottom: "16%",
          width: 180,
          height: 3,
          borderRadius: 999,
          overflow: "hidden",
          background: C.progressTrack,
        }}
      >
        <div
          style={{
            width: "60%",
            height: "100%",
            borderRadius: 999,
            background: `linear-gradient(90deg, ${C.teal}, ${C.tealDeep})`,
            boxShadow: `0 0 10px ${C.teal}`,
            animation: "ai-progress 1.4s ease-in-out infinite",
            willChange: "transform",
          }}
        />
      </div>

      <span
        style={{
          position: "absolute",
          bottom: "10.5%",
          fontSize: 10.5,
          letterSpacing: "0.18em",
          textTransform: "uppercase",
          color: C.caption,
        }}
      >
        Loading market intelligence
      </span>
    </div>
  );
}

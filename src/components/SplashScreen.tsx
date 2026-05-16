import { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * Lightweight, full-fidelity animated splash screen.
 *
 * Visually identical to the rich Android/React splash (candlesticks, sweeping
 * price line, halo, branded progress strip) but implemented with pure CSS
 * keyframes + inline SVG — zero framer-motion / lucide-react dependencies, so
 * the chunk required to render this stays tiny.
 *
 * Dismissal: self-dismisses when MainApp dispatches `algoinsight:app-ready`
 * AND the minimum visible window has elapsed. Hard safety cap so we never
 * trap the user on splash.
 */

const SESSION_KEY = "algoinsight_splash_shown_v3";
const MIN_VISIBLE_MS = 1500;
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
    gain: "#22C55E",
    loss: "#EF4444",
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
    gain: "#16A34A",
    loss: "#DC2626",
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

const CANDLES = [
  { x: 30,  o: 80, c: 62, h: 56, l: 86, up: true  },
  { x: 70,  o: 62, c: 70, h: 58, l: 76, up: false },
  { x: 110, o: 70, c: 52, h: 48, l: 74, up: true  },
  { x: 150, o: 52, c: 58, h: 48, l: 64, up: false },
  { x: 190, o: 58, c: 40, h: 34, l: 62, up: true  },
  { x: 230, o: 40, c: 48, h: 34, l: 54, up: false },
  { x: 270, o: 48, c: 28, h: 22, l: 52, up: true  },
  { x: 310, o: 28, c: 36, h: 22, l: 42, up: false },
  { x: 350, o: 36, c: 18, h: 12, l: 40, up: true  },
];

const KEYFRAMES = `
@keyframes ai-fade-out { from { opacity: 1 } to { opacity: 0 } }
@keyframes ai-logo-in {
  from { opacity: 0; transform: scale(0.78) translateY(6px); }
  to   { opacity: 1; transform: scale(1) translateY(0); }
}
@keyframes ai-text-in {
  from { opacity: 0; transform: translateY(6px); }
  to   { opacity: 1; transform: translateY(0); }
}
@keyframes ai-fade-in { from { opacity: 0 } to { opacity: 1 } }
@keyframes ai-halo {
  0%, 100% { opacity: 0.45; transform: scale(1.1); }
  50%      { opacity: 0.7;  transform: scale(1.25); }
}
@keyframes ai-glow {
  0%, 100% { box-shadow: 0 0 24px var(--ai-halo-b); }
  50%      { box-shadow: 0 0 56px var(--ai-halo-a); }
}
@keyframes ai-candle-in {
  from { opacity: 0; transform: translateY(6px); }
  to   { opacity: 0.55; transform: translateY(0); }
}
@keyframes ai-line-draw {
  from { stroke-dashoffset: var(--ai-line-len); }
  to   { stroke-dashoffset: 0; }
}
@keyframes ai-progress {
  0%   { transform: translateX(-100%); }
  100% { transform: translateX(120%); }
}
`;

// Approximate path length for the price line so we can dash-offset animate it.
const LINE_LEN = 460;

export default function SplashScreen() {
  const [show, setShow] = useState(() => {
    if (typeof window === "undefined") return false;
    return !sessionStorage.getItem(SESSION_KEY);
  });
  const [closing, setClosing] = useState(false);
  const [mode] = useState<Mode>(() => readThemeMode());
  const C = PALETTES[mode];
  const mountedAt = useRef(Date.now());

  // Drop the Capacitor native splash on the first painted frame.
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
        /* ignore on web */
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

  // Dismiss on MainApp ready (or safety cap).
  useEffect(() => {
    if (!show) return;
    let appReady = false;
    let dismissTimer: number | undefined;

    const finish = () => {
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
      finish();
    };

    window.addEventListener(READY_EVENT, onReady);
    if ((window as any).__algoinsightReady__) onReady();

    const safety = window.setTimeout(onReady, MAX_VISIBLE_MS);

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
        ["--ai-halo-a" as any]: C.haloA,
        ["--ai-halo-b" as any]: C.haloB,
        ["--ai-line-len" as any]: `${LINE_LEN}`,
      }}
    >
      <style>{KEYFRAMES}</style>

      {/* Subtle grid backdrop — TradingView vibe */}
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

      {/* Animated candlestick + price line band */}
      <svg
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          width: "100%",
          top: "58%",
          height: 160,
          pointerEvents: "none",
        }}
        viewBox="0 0 400 120"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id="ai-line" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0%" stopColor={C.teal} stopOpacity="0" />
            <stop offset="50%" stopColor={C.teal} stopOpacity="1" />
            <stop offset="100%" stopColor={C.tealDeep} stopOpacity="0" />
          </linearGradient>
          <linearGradient id="ai-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={C.teal} stopOpacity="0.32" />
            <stop offset="100%" stopColor={C.teal} stopOpacity="0" />
          </linearGradient>
        </defs>

        {CANDLES.map((cs, i) => {
          const color = cs.up ? C.gain : C.loss;
          const top = Math.min(cs.o, cs.c);
          const h = Math.abs(cs.c - cs.o);
          const delay = 0.25 + i * 0.05;
          return (
            <g
              key={i}
              style={{
                opacity: 0,
                animation: `ai-candle-in 400ms ease-out ${delay}s forwards`,
              }}
            >
              <line x1={cs.x} x2={cs.x} y1={cs.h} y2={cs.l} stroke={color} strokeWidth="1" opacity="0.7" />
              <rect x={cs.x - 4} y={top} width="8" height={Math.max(h, 2)} fill={color} rx="1" />
            </g>
          );
        })}

        {/* Filled area under the line */}
        <path
          d="M0,90 L40,72 L80,80 L120,55 L160,66 L200,40 L240,52 L280,28 L320,40 L360,16 L400,28 L400,120 L0,120 Z"
          fill="url(#ai-fill)"
          style={{ opacity: 0, animation: "ai-fade-in 1.1s ease-out 0.3s forwards" }}
        />
        {/* Drawn price line */}
        <path
          d="M0,90 L40,72 L80,80 L120,55 L160,66 L200,40 L240,52 L280,28 L320,40 L360,16 L400,28"
          fill="none"
          stroke="url(#ai-line)"
          strokeWidth="2"
          strokeLinecap="round"
          style={{
            filter: `drop-shadow(0 0 6px ${C.teal})`,
            strokeDasharray: LINE_LEN,
            strokeDashoffset: LINE_LEN,
            animation: "ai-line-draw 1.6s ease-in-out 0.2s forwards",
          }}
        />
      </svg>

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
          {/* Inline Zap icon — no lucide-react dep */}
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
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 6,
            opacity: 0,
            animation: "ai-text-in 500ms ease-out 0.3s forwards",
          }}
        >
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
          opacity: 0,
          animation: "ai-fade-in 400ms ease-out 0.5s forwards",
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
          opacity: 0,
          animation: "ai-fade-in 400ms ease-out 0.8s forwards",
        }}
      >
        Loading market intelligence
      </span>
    </div>
  );
}

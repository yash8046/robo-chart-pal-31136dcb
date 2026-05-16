import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Zap } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { useAuth } from '@/contexts/AuthContext';

const SESSION_KEY = 'algoinsight_splash_shown_v3';
const MIN_VISIBLE_MS = 900;
const MAX_VISIBLE_MS = 4500;

// Brand palette per theme. Sourced from index.css design tokens.
const PALETTES = {
  dark: {
    bg: '#0B0F1A',
    surface: 'rgba(255,255,255,0.04)',
    grid: 'rgba(255,255,255,0.06)',
    teal: '#2DD4BF',
    tealDeep: '#14B8A6',
    tealHaloA: 'rgba(45,212,191,0.40)',
    tealHaloB: 'rgba(45,212,191,0.08)',
    tileBg: 'linear-gradient(135deg, rgba(45,212,191,0.22), rgba(20,184,166,0.10))',
    tileBorder: 'rgba(45,212,191,0.30)',
    title: '#FFFFFF',
    subtitle: 'rgba(255,255,255,0.45)',
    caption: 'rgba(255,255,255,0.40)',
    progressTrack: 'rgba(255,255,255,0.08)',
    gain: '#22C55E',
    loss: '#EF4444',
    bgGradient:
      'radial-gradient(circle at 50% 35%, rgba(45,212,191,0.22) 0%, rgba(45,212,191,0) 55%),' +
      'radial-gradient(circle at 50% 78%, rgba(20,184,166,0.10) 0%, rgba(20,184,166,0) 60%),' +
      '#0B0F1A',
  },
  light: {
    bg: '#F4F7FB',
    surface: 'rgba(15,23,42,0.04)',
    grid: 'rgba(15,23,42,0.06)',
    teal: '#14B8A6',
    tealDeep: '#0D9488',
    tealHaloA: 'rgba(20,184,166,0.30)',
    tealHaloB: 'rgba(20,184,166,0.06)',
    tileBg: 'linear-gradient(135deg, rgba(20,184,166,0.18), rgba(45,212,191,0.08))',
    tileBorder: 'rgba(20,184,166,0.35)',
    title: '#0F172A',
    subtitle: 'rgba(15,23,42,0.55)',
    caption: 'rgba(15,23,42,0.50)',
    progressTrack: 'rgba(15,23,42,0.08)',
    gain: '#16A34A',
    loss: '#DC2626',
    bgGradient:
      'radial-gradient(circle at 50% 35%, rgba(20,184,166,0.20) 0%, rgba(20,184,166,0) 55%),' +
      'radial-gradient(circle at 50% 78%, rgba(45,212,191,0.10) 0%, rgba(45,212,191,0) 60%),' +
      '#F4F7FB',
  },
} as const;

type Mode = keyof typeof PALETTES;
function readThemeMode(): Mode {
  try {
    return localStorage.getItem('algoinsight-theme') === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

/**
 * Premium animated splash overlay. Branded to match Algo Insight:
 * deep-navy glassmorphism + teal-cyan primary, animated candlesticks and a
 * sweeping price line, neon glow, fintech progress strip. Uses transform/opacity
 * only so it stays 60fps on low-end Android.
 *
 * Renders over the inline #boot-splash and hides the native Capacitor splash
 * as soon as it paints — single continuous splash experience.
 */
export default function SplashOverlay() {
  const { loading } = useAuth();
  const [show, setShow] = useState(() => {
    if (typeof window === 'undefined') return false;
    return !sessionStorage.getItem(SESSION_KEY);
  });
  const [progress, setProgress] = useState(8);
  const [mountedAt] = useState(() => Date.now());
  const [mode] = useState<Mode>(() => readThemeMode());
  const C = PALETTES[mode];

  // Take over from the native + inline splash on first paint.
  useEffect(() => {
    if (!show) return;
    const boot = document.getElementById('boot-splash');
    if (boot) {
      boot.classList.add('hide');
      setTimeout(() => boot.remove(), 360);
    }
    if (Capacitor.isNativePlatform()) {
      import('@capacitor/splash-screen')
        .then(({ SplashScreen }) => SplashScreen.hide({ fadeOutDuration: 200 }))
        .catch(() => {});
    }
  }, [show]);

  // Smooth eased fake-progress until auth resolves.
  useEffect(() => {
    if (!show) return;
    const id = setInterval(() => {
      setProgress((p) => (p < 90 ? p + (90 - p) * 0.08 : p));
    }, 90);
    return () => clearInterval(id);
  }, [show]);

  // Dismiss when auth resolves (min visible + hard max-timeout safety net).
  useEffect(() => {
    if (!show) return;
    const elapsed = Date.now() - mountedAt;
    let dismissTimer: number | undefined;
    if (!loading) {
      const remaining = Math.max(0, MIN_VISIBLE_MS - elapsed);
      dismissTimer = window.setTimeout(() => {
        setProgress(100);
        sessionStorage.setItem(SESSION_KEY, '1');
        window.setTimeout(() => setShow(false), 220);
      }, remaining);
    }
    const safety = window.setTimeout(() => {
      sessionStorage.setItem(SESSION_KEY, '1');
      setShow(false);
    }, Math.max(MAX_VISIBLE_MS - elapsed, 800));
    return () => {
      if (dismissTimer) clearTimeout(dismissTimer);
      clearTimeout(safety);
    };
  }, [loading, mountedAt, show]);

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
          className="fixed inset-0 z-[2147483647] flex flex-col items-center justify-center overflow-hidden"
          style={{
            background:
              `radial-gradient(circle at 50% 35%, rgba(45,212,191,0.22) 0%, rgba(45,212,191,0) 55%),` +
              `radial-gradient(circle at 50% 78%, rgba(20,184,166,0.10) 0%, rgba(20,184,166,0) 60%),` +
              BRAND.bg,
            paddingTop: 'env(safe-area-inset-top)',
            paddingBottom: 'env(safe-area-inset-bottom)',
          }}
        >
          {/* Subtle grid backdrop — TradingView vibe. Pure CSS, zero JS cost. */}
          <div
            aria-hidden
            className="absolute inset-0 pointer-events-none opacity-[0.18]"
            style={{
              backgroundImage:
                'linear-gradient(rgba(255,255,255,0.06) 1px, transparent 1px),' +
                'linear-gradient(90deg, rgba(255,255,255,0.06) 1px, transparent 1px)',
              backgroundSize: '40px 40px',
              maskImage:
                'radial-gradient(ellipse at center, #000 30%, transparent 75%)',
              WebkitMaskImage:
                'radial-gradient(ellipse at center, #000 30%, transparent 75%)',
            }}
          />

          {/* Animated candlestick + price line band */}
          <svg
            className="absolute inset-x-0 w-full pointer-events-none"
            style={{ top: '58%', height: '160px' }}
            viewBox="0 0 400 120"
            preserveAspectRatio="none"
          >
            <defs>
              <linearGradient id="ai-line" x1="0" x2="1" y1="0" y2="0">
                <stop offset="0%" stopColor={BRAND.teal} stopOpacity="0" />
                <stop offset="50%" stopColor={BRAND.teal} stopOpacity="1" />
                <stop offset="100%" stopColor={BRAND.tealDeep} stopOpacity="0" />
              </linearGradient>
              <linearGradient id="ai-fill" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={BRAND.teal} stopOpacity="0.32" />
                <stop offset="100%" stopColor={BRAND.teal} stopOpacity="0" />
              </linearGradient>
            </defs>

            {/* Candlesticks — alternating gain/loss, faint */}
            {[
              { x: 30,  o: 80, c: 62, h: 56, l: 86, up: true  },
              { x: 70,  o: 62, c: 70, h: 58, l: 76, up: false },
              { x: 110, o: 70, c: 52, h: 48, l: 74, up: true  },
              { x: 150, o: 52, c: 58, h: 48, l: 64, up: false },
              { x: 190, o: 58, c: 40, h: 34, l: 62, up: true  },
              { x: 230, o: 40, c: 48, h: 34, l: 54, up: false },
              { x: 270, o: 48, c: 28, h: 22, l: 52, up: true  },
              { x: 310, o: 28, c: 36, h: 22, l: 42, up: false },
              { x: 350, o: 36, c: 18, h: 12, l: 40, up: true  },
            ].map((cs, i) => {
              const color = cs.up ? BRAND.gain : BRAND.loss;
              const top = Math.min(cs.o, cs.c);
              const h = Math.abs(cs.c - cs.o);
              return (
                <motion.g
                  key={i}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 0.55, y: 0 }}
                  transition={{ delay: 0.25 + i * 0.05, duration: 0.4 }}
                >
                  <line x1={cs.x} x2={cs.x} y1={cs.h} y2={cs.l} stroke={color} strokeWidth="1" opacity="0.7" />
                  <rect x={cs.x - 4} y={top} width="8" height={Math.max(h, 2)} fill={color} rx="1" />
                </motion.g>
              );
            })}

            {/* Sweeping price line — the hero motion */}
            <motion.path
              d="M0,90 L40,72 L80,80 L120,55 L160,66 L200,40 L240,52 L280,28 L320,40 L360,16 L400,28 L400,120 L0,120 Z"
              fill="url(#ai-fill)"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 1.1, delay: 0.3 }}
            />
            <motion.path
              d="M0,90 L40,72 L80,80 L120,55 L160,66 L200,40 L240,52 L280,28 L320,40 L360,16 L400,28"
              fill="none"
              stroke="url(#ai-line)"
              strokeWidth="2"
              strokeLinecap="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 1.6, ease: 'easeInOut' }}
              style={{ filter: `drop-shadow(0 0 6px ${BRAND.teal})` }}
            />
          </svg>

          {/* Soft halo behind the logo */}
          <motion.div
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{ opacity: [0, 0.65, 0.45], scale: [0.7, 1.25, 1.1] }}
            transition={{ duration: 1.8, ease: 'easeOut', repeat: Infinity, repeatType: 'reverse' }}
            className="absolute w-[320px] h-[320px] rounded-full pointer-events-none"
            style={{
              background:
                `radial-gradient(circle, rgba(45,212,191,0.40) 0%, rgba(45,212,191,0.08) 45%, transparent 70%)`,
              filter: 'blur(28px)',
              willChange: 'transform, opacity',
            }}
          />

          {/* Logo */}
          <motion.div
            initial={{ opacity: 0, scale: 0.78, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
            className="relative flex flex-col items-center gap-4"
          >
            <motion.div
              animate={{
                boxShadow: [
                  `0 0 0px rgba(45,212,191,0)`,
                  `0 0 56px rgba(45,212,191,0.55)`,
                  `0 0 32px rgba(45,212,191,0.32)`,
                ],
              }}
              transition={{ duration: 1.8, ease: 'easeInOut', repeat: Infinity, repeatType: 'reverse' }}
              className="p-5 rounded-[22px] border backdrop-blur-xl"
              style={{
                background: `linear-gradient(135deg, rgba(45,212,191,0.22), rgba(20,184,166,0.10))`,
                borderColor: 'rgba(45,212,191,0.30)',
                willChange: 'transform, box-shadow',
              }}
            >
              <Zap className="w-14 h-14" strokeWidth={2.2} style={{ color: BRAND.teal, filter: `drop-shadow(0 0 10px ${BRAND.teal})` }} />
            </motion.div>
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3, duration: 0.5 }}
              className="flex flex-col items-center gap-1.5"
            >
              <span
                className="text-[26px] font-bold tracking-tight text-white"
                style={{ fontFamily: 'Poppins, system-ui, sans-serif' }}
              >
                Algo<span style={{ color: BRAND.teal }}>Insight</span>
              </span>
              <span className="text-[10.5px] uppercase tracking-[0.28em] text-white/45">
                AI Market Analysis
              </span>
            </motion.div>
          </motion.div>

          {/* Progress strip */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.5, duration: 0.4 }}
            className="absolute bottom-[16%] w-[180px] h-[3px] rounded-full overflow-hidden"
            style={{ background: 'rgba(255,255,255,0.08)' }}
          >
            <div
              className="h-full rounded-full"
              style={{
                width: `${progress}%`,
                background: `linear-gradient(90deg, ${BRAND.teal}, ${BRAND.tealDeep})`,
                boxShadow: `0 0 10px ${BRAND.teal}`,
                transition: 'width 200ms ease-out',
                willChange: 'width',
              }}
            />
          </motion.div>

          <motion.span
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.8 }}
            className="absolute bottom-[10.5%] text-[10.5px] tracking-[0.18em] uppercase text-white/40"
          >
            Loading market intelligence
          </motion.span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

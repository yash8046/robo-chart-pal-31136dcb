import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Zap } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { useAuth } from '@/contexts/AuthContext';

const SESSION_KEY = 'algoinsight_splash_shown_v2';
const MIN_VISIBLE_MS = 900;   // never flash shorter than this — feels cheap
const MAX_VISIBLE_MS = 4500;  // never block app longer than this — safety net

/**
 * Premium animated splash overlay shown while the app initialises.
 *
 *  • Paints over the inline #boot-splash from index.html (no white flash).
 *  • Stays until auth has resolved (with min/max bounds for polish + safety).
 *  • Calls Capacitor SplashScreen.hide() as soon as it has rendered so the
 *    native splash hands off seamlessly to this one.
 *  • Shown once per session — subsequent in-session route loads use the
 *    lighter AppSkeleton fallback instead.
 */
export default function SplashOverlay() {
  const { loading } = useAuth();
  const [show, setShow] = useState(() => {
    if (typeof window === 'undefined') return false;
    return !sessionStorage.getItem(SESSION_KEY);
  });
  const [progress, setProgress] = useState(8);
  const [mountedAt] = useState(() => Date.now());

  // Hide the native Capacitor splash + the inline boot splash as soon as
  // this overlay paints — guarantees a single, premium splash visual.
  useEffect(() => {
    if (!show) return;
    const boot = document.getElementById('boot-splash');
    if (boot) {
      boot.classList.add('hide');
      setTimeout(() => boot.remove(), 400);
    }
    if (Capacitor.isNativePlatform()) {
      import('@capacitor/splash-screen')
        .then(({ SplashScreen }) => SplashScreen.hide({ fadeOutDuration: 250 }))
        .catch(() => {});
    }
  }, [show]);

  // Smooth fake-progress that eases toward 90% while we wait for auth,
  // then snaps to 100% before fading out.
  useEffect(() => {
    if (!show) return;
    const id = setInterval(() => {
      setProgress((p) => (p < 90 ? p + (90 - p) * 0.08 : p));
    }, 80);
    return () => clearInterval(id);
  }, [show]);

  // Dismiss once auth has resolved (respecting min visible time),
  // with a hard max-timeout safety net so we never trap the user.
  useEffect(() => {
    if (!show) return;
    const elapsed = Date.now() - mountedAt;
    const remaining = Math.max(0, MIN_VISIBLE_MS - elapsed);

    let dismissTimer: number | undefined;
    if (!loading) {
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
          transition={{ duration: 0.45, ease: 'easeOut' }}
          className="fixed inset-0 z-[2147483647] flex flex-col items-center justify-center overflow-hidden"
          style={{
            background:
              'radial-gradient(circle at 50% 35%, rgba(56,189,248,0.20) 0%, rgba(56,189,248,0) 55%),' +
              'radial-gradient(circle at 50% 70%, rgba(168,85,247,0.14) 0%, rgba(168,85,247,0) 60%),' +
              '#0B0F1A',
            paddingTop: 'env(safe-area-inset-top)',
            paddingBottom: 'env(safe-area-inset-bottom)',
          }}
        >
          {/* Animated trading chart line in the background */}
          <svg
            className="absolute inset-x-0 bottom-1/3 w-full opacity-30"
            viewBox="0 0 400 120"
            preserveAspectRatio="none"
            style={{ height: '180px' }}
          >
            <defs>
              <linearGradient id="splash-line" x1="0" x2="1" y1="0" y2="0">
                <stop offset="0%" stopColor="#38BDF8" stopOpacity="0" />
                <stop offset="50%" stopColor="#38BDF8" stopOpacity="1" />
                <stop offset="100%" stopColor="#A855F7" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="splash-fill" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.35" />
                <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
              </linearGradient>
            </defs>
            <motion.path
              d="M0,90 L40,70 L80,82 L120,55 L160,68 L200,40 L240,52 L280,28 L320,42 L360,18 L400,30 L400,120 L0,120 Z"
              fill="url(#splash-fill)"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 1.2, delay: 0.2 }}
            />
            <motion.path
              d="M0,90 L40,70 L80,82 L120,55 L160,68 L200,40 L240,52 L280,28 L320,42 L360,18 L400,30"
              fill="none"
              stroke="url(#splash-line)"
              strokeWidth="2"
              strokeLinecap="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 1.6, ease: 'easeInOut' }}
            />
          </svg>

          {/* Glow halo */}
          <motion.div
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: [0, 0.7, 0.5], scale: [0.6, 1.3, 1.15] }}
            transition={{ duration: 1.6, ease: 'easeOut', repeat: Infinity, repeatType: 'reverse' }}
            className="absolute w-[320px] h-[320px] rounded-full pointer-events-none"
            style={{
              background:
                'radial-gradient(circle, rgba(56,189,248,0.35) 0%, rgba(56,189,248,0.08) 45%, transparent 70%)',
              filter: 'blur(24px)',
            }}
          />

          {/* Logo */}
          <motion.div
            initial={{ opacity: 0, scale: 0.75, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
            className="relative flex flex-col items-center gap-4"
          >
            <motion.div
              animate={{
                boxShadow: [
                  '0 0 0px rgba(56,189,248,0)',
                  '0 0 48px rgba(56,189,248,0.55)',
                  '0 0 28px rgba(56,189,248,0.35)',
                ],
              }}
              transition={{ duration: 1.8, ease: 'easeInOut', repeat: Infinity, repeatType: 'reverse' }}
              className="p-5 rounded-3xl border backdrop-blur-xl"
              style={{
                background: 'linear-gradient(135deg, rgba(56,189,248,0.18), rgba(168,85,247,0.18))',
                borderColor: 'rgba(255,255,255,0.10)',
              }}
            >
              <Zap className="w-14 h-14" strokeWidth={2.2} style={{ color: '#38BDF8' }} />
            </motion.div>
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.35, duration: 0.5 }}
              className="flex flex-col items-center gap-1"
            >
              <span className="text-2xl font-bold tracking-tight text-white">AlgoInsight</span>
              <span className="text-[11px] uppercase tracking-[0.22em] text-white/50">
                AI Market Analysis
              </span>
            </motion.div>
          </motion.div>

          {/* Progress bar */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.5, duration: 0.4 }}
            className="absolute bottom-[18%] w-[180px] h-[3px] rounded-full overflow-hidden"
            style={{ background: 'rgba(255,255,255,0.08)' }}
          >
            <motion.div
              className="h-full rounded-full"
              style={{
                width: `${progress}%`,
                background: 'linear-gradient(90deg, #38BDF8, #A855F7)',
                boxShadow: '0 0 10px rgba(56,189,248,0.6)',
              }}
              transition={{ ease: 'easeOut' }}
            />
          </motion.div>

          <motion.span
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.8 }}
            className="absolute bottom-[12%] text-[11px] tracking-wider text-white/40"
          >
            Loading market intelligence…
          </motion.span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

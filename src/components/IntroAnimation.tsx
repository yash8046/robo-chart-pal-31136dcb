import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Zap } from 'lucide-react';
import { Capacitor } from '@capacitor/core';

const SESSION_KEY = 'algoinsight_intro_shown';

/**
 * Lightweight brand intro shown once per session after the native splash hides.
 *
 * Performance notes (Android Capacitor):
 *  - Animate ONLY `opacity` and `transform` so the compositor can run the
 *    whole thing on the GPU at 60fps. Earlier versions animated `boxShadow`
 *    and `filter: blur(20px)` which forced per-frame paint + composite on
 *    every WebView tick and visibly stuttered.
 *  - The glow is a static pre-blurred radial gradient (no animated filter).
 *  - Total duration trimmed to ~1.6s so it never holds up the UI.
 */
export default function IntroAnimation() {
  const [show, setShow] = useState(() => {
    if (typeof window === 'undefined') return false;
    if (!Capacitor.isNativePlatform()) return false;
    return !sessionStorage.getItem(SESSION_KEY);
  });

  useEffect(() => {
    if (!show) return;
    sessionStorage.setItem(SESSION_KEY, '1');
    const timer = setTimeout(() => setShow(false), 1600);
    return () => clearTimeout(timer);
  }, [show]);

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="intro"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35, ease: 'easeOut' }}
          className="fixed inset-0 z-[300] flex items-center justify-center pointer-events-none"
          style={{ willChange: 'opacity', backgroundColor: 'hsl(var(--background))' }}
        >
          {/* Static GPU-cheap glow — no animated filter/box-shadow */}
          <div
            aria-hidden
            className="absolute w-[280px] h-[280px] rounded-full"
            style={{
              background:
                'radial-gradient(circle, hsl(var(--primary) / 0.28) 0%, hsl(var(--primary) / 0.06) 45%, transparent 70%)',
              transform: 'translateZ(0)',
            }}
          />

          {/* Logo card — only transform + opacity animated */}
          <motion.div
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="relative flex flex-col items-center gap-3"
            style={{ willChange: 'transform, opacity' }}
          >
            <div className="p-5 rounded-3xl bg-primary/10 border border-primary/30">
              <Zap className="w-12 h-12 text-primary" strokeWidth={2.2} />
            </div>
            <motion.span
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.18, duration: 0.35 }}
              className="text-xl font-bold tracking-tight text-foreground"
              style={{ willChange: 'transform, opacity' }}
            >
              AlgoInsight
            </motion.span>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

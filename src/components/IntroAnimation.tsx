import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Zap } from 'lucide-react';

const SESSION_KEY = 'algoinsight_intro_shown';

/**
 * Brief logo intro shown once per session right after the native splash hides.
 * Fades in, scales up with a glow pulse, then smoothly fades out into the app.
 */
export default function IntroAnimation() {
  const [show, setShow] = useState(() => {
    if (typeof window === 'undefined') return false;
    if (!window.matchMedia) return false;
    const isNative = window.location.protocol === 'capacitor:' || document.documentElement.classList.contains('ion-ce');
    if (!isNative) return false;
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
          transition={{ duration: 0.5, ease: 'easeOut' }}
          className="fixed inset-0 z-[300] flex items-center justify-center pointer-events-none"
        >
          <img
            src="/splash-screen.png"
            alt="Algo Insight splash"
            className="absolute inset-0 h-full w-full object-cover"
          />
          {/* Ambient glow */}
          <motion.div
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: [0, 0.7, 0.5], scale: [0.6, 1.4, 1.2] }}
            transition={{ duration: 1.4, ease: 'easeOut' }}
            className="absolute w-[280px] h-[280px] rounded-full"
            style={{
              background:
                'radial-gradient(circle, hsl(var(--primary) / 0.35) 0%, hsl(var(--primary) / 0.08) 45%, transparent 70%)',
              filter: 'blur(20px)',
            }}
          />

          {/* Logo card */}
          <motion.div
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
            className="relative flex flex-col items-center gap-3"
          >
            <motion.div
              animate={{
                boxShadow: [
                  '0 0 0px hsl(var(--primary) / 0)',
                  '0 0 40px hsl(var(--primary) / 0.55)',
                  '0 0 24px hsl(var(--primary) / 0.35)',
                ],
              }}
              transition={{ duration: 1.4, ease: 'easeInOut' }}
              className="p-5 rounded-3xl bg-primary/10 border border-primary/30 backdrop-blur-xl"
            >
              <Zap className="w-12 h-12 text-primary" strokeWidth={2.2} />
            </motion.div>
            <motion.span
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3, duration: 0.5 }}
              className="text-xl font-bold tracking-tight text-foreground"
            >
              AlgoInsight
            </motion.span>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

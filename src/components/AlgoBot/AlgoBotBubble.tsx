import { useEffect, useState, lazy, Suspense } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';
import AlgoBotFace from './AlgoBotFace';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useFeatureEnabled } from '@/lib/featureFlags';

const AlgoBotPanel = lazy(() => import('./AlgoBotPanel'));

// Charts is a focused trading workspace — the bubble was overlapping the
// floating drawing toolbar / edit toolbar, so we hide it there entirely.
const HIDDEN_ROUTES = ['/auth', '/auth/callback', '/native-auth', '/reset-password', '/admin', '/charts'];
const CHARTS_ROUTES: string[] = [];

export default function AlgoBotBubble() {
  const [open, setOpen] = useState(false);
  const [hasUnread, setHasUnread] = useState(false);
  const [showGreeting, setShowGreeting] = useState(false);
  const location = useLocation();
  const { user } = useAuth();
  const botFlagEnabled = useFeatureEnabled('algo_bot_enabled');
  const aiKillSwitchOn = useFeatureEnabled('ai_global_kill');
  const botEnabled = botFlagEnabled && !aiKillSwitchOn;

  useEffect(() => {
    if (open) {
      setHasUnread(false);
      setShowGreeting(false);
    }
  }, [open]);

  // Show greeting bubble once per session on app load
  useEffect(() => {
    if (!user) return;
    if (sessionStorage.getItem('algobot:greeted')) return;
    const show = setTimeout(() => {
      setShowGreeting(true);
      sessionStorage.setItem('algobot:greeted', '1');
    }, 1500);
    const hide = setTimeout(() => setShowGreeting(false), 9000);
    return () => { clearTimeout(show); clearTimeout(hide); };
  }, [user]);

  // Subtle initial pulse as a one-time onboarding hint
  useEffect(() => {
    if (!user) return;
    const seen = localStorage.getItem('algobot:seen');
    if (!seen) {
      setHasUnread(true);
      const t = setTimeout(() => localStorage.setItem('algobot:seen', '1'), 4000);
      return () => clearTimeout(t);
    }
  }, [user]);

  const hidden = !user || !botEnabled || HIDDEN_ROUTES.some((r) => location.pathname.startsWith(r));
  if (hidden) return null;

  const onChartsPage = CHARTS_ROUTES.some((r) => location.pathname.startsWith(r));

  return (
    <>
      {!open && (
        <motion.button
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 300, damping: 22, delay: 0.3 }}
          whileHover={{ scale: 1.06 }}
          whileTap={{ scale: 0.92 }}
          onClick={() => setOpen(true)}
          className={`fixed ${onChartsPage ? 'z-[130]' : 'z-[170]'} w-14 h-14 rounded-full flex items-center justify-center group`}
          style={{
            right: 'calc(env(safe-area-inset-right, 0px) + 0.75rem)',
            bottom: onChartsPage
              ? 'calc(env(safe-area-inset-bottom, 0px) + 176px)'
              : 'calc(env(safe-area-inset-bottom, 0px) + 76px)',
          }}
          aria-label="Open Algo Bot"
        >
          {/* Pulse ring */}
          {!onChartsPage && <span className="absolute inset-0 rounded-full bg-primary/30 animate-ping" style={{ animationDuration: '2.4s' }} />}
          {/* Main bubble */}
          <span className="relative w-14 h-14 rounded-full bg-gradient-to-br from-primary via-primary/80 to-primary/40 backdrop-blur-xl flex items-center justify-center shadow-[0_8px_32px_hsl(var(--primary)/0.45),0_0_0_1px_hsl(var(--primary)/0.4)_inset] border border-primary/30 transition-all group-hover:shadow-[0_12px_36px_hsl(var(--primary)/0.6),0_0_0_1px_hsl(var(--primary)/0.6)_inset]">
            <span className="text-primary-foreground"><AlgoBotFace size={32} /></span>
            {hasUnread && (
              <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-rose-500 ring-2 ring-background animate-pulse" />
            )}
          </span>
        </motion.button>
      )}
      <Suspense fallback={null}>
        <AlgoBotPanel open={open} onClose={() => setOpen(false)} />
      </Suspense>
    </>
  );
}

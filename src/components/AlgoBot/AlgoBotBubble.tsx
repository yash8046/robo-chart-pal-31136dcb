import { usePageVisible } from '@/hooks/usePageVisible';
import { useEffect, useState, lazy, Suspense } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';
import AlgoBotFace from './AlgoBotFace';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useFeatureEnabled } from '@/lib/featureFlags';

const AlgoBotPanel = lazy(() =>
  import('./AlgoBotPanel').catch((err) => {
    // Stale chunk after redeploy — reload once to fetch the new bundle.
    if (!sessionStorage.getItem('chunk_reload_AlgoBotPanel')) {
      sessionStorage.setItem('chunk_reload_AlgoBotPanel', '1');
      window.location.reload();
    }
    throw err;
  })
);

// Charts is a focused trading workspace — the bubble was overlapping the
// floating drawing toolbar / edit toolbar, so we hide it there entirely.
const HIDDEN_ROUTES = ['/auth', '/auth/callback', '/native-auth', '/reset-password', '/admin', '/charts', '/fno', '/mcx'];
const CHARTS_ROUTES: string[] = [];

export default function AlgoBotBubble() {
  const [open, setOpen] = useState(false);
  const [hasUnread, setHasUnread] = useState(false);
  const [showGreeting, setShowGreeting] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const location = useLocation();
  // Continuous CSS animations keep the compositor (and on Adreno devices the
  // GPU) busy even when the app is not on screen. Pause every looping effect
  // while the document is hidden.
  const pageVisible = usePageVisible();
  const { user, isGuest } = useAuth();
  const botFlagEnabled = useFeatureEnabled('algo_bot_enabled');
  const aiKillSwitchOn = useFeatureEnabled('ai_global_kill');
  const botEnabled = botFlagEnabled && !aiKillSwitchOn;

  // Hide bubble whenever a bottom sheet/modal/guided-tour is open so it doesn't overlap UI.
  useEffect(() => {
    const sync = () => setSheetOpen(
      document.body.classList.contains('sheet-open') ||
      document.body.classList.contains('fno-terminal-open') ||
      document.body.classList.contains('guided-tour-active') ||
      document.body.classList.contains('promo-open')
    );
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, []);

  useEffect(() => {
    if (open) {
      setHasUnread(false);
      setShowGreeting(false);
    }
  }, [open]);

  // Show greeting bubble on every app session.
  // Auto-hides after 8s but can be dismissed via X for the current session.
  useEffect(() => {
    if (!user) return;
    if (sessionStorage.getItem('algobot:greetingDismissed')) return;
    const show = setTimeout(() => setShowGreeting(true), 1200);
    const hide = setTimeout(() => setShowGreeting(false), 9200);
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

  const hidden = (!user && !isGuest) || !botEnabled || sheetOpen || HIDDEN_ROUTES.some((r) => location.pathname.startsWith(r));
  if (hidden) return null;

  const onChartsPage = CHARTS_ROUTES.some((r) => location.pathname.startsWith(r));

  return (
    <>
      {!open && (
        <motion.button
          initial={{ scale: 0, opacity: 0, rotate: -30 }}
          animate={{ scale: 1, opacity: 1, rotate: 0 }}
          transition={{ type: 'spring', stiffness: 300, damping: 18, delay: 0.3 }}
          whileHover={{ scale: 1.08, rotate: [0, -6, 6, -3, 0], transition: { rotate: { duration: 0.5 } } }}
          whileTap={{ scale: 0.82, rotate: -12, transition: { type: 'spring', stiffness: 500, damping: 14 } }}
          onClick={() => setOpen(true)}
          className={`fixed ${onChartsPage ? 'z-[130]' : 'z-[170]'} w-14 h-14 rounded-full flex items-center justify-center group`}
          style={{
            right: 'calc(env(safe-area-inset-right, 0px) + 0.75rem)',
            bottom: onChartsPage
              ? 'calc(env(safe-area-inset-bottom, 0px) + 176px)'
              : 'calc(env(safe-area-inset-bottom, 0px) + 120px)',
          }}
          aria-label="Open Algo Bot"
          // Native AdMob Native Ads render in an Android overlay ABOVE the
          // WebView, so no CSS z-index can beat them. Tagging the bubble as an
          // ad safe zone makes the native overlay clip itself (visually AND for
          // touch) around this element, so the bot stays visible + clickable.
          data-ad-safe-zone="algobot"
        >
          {/* Pulse ring */}
          {!onChartsPage && pageVisible && (
            <span
              className="absolute inset-0 rounded-full bg-primary/30 animate-ping"
              // A few pulses to be noticed; an endless one keeps the screen redrawing on every page.
              style={{ animationDuration: '2.4s', animationIterationCount: 3, animationFillMode: 'forwards' }}
            />
          )}
          {/* Tap burst ring — expands & fades on every press */}
          <motion.span
            key="tap-burst"
            className="absolute inset-0 rounded-full border-2 border-primary/60 pointer-events-none"
            initial={false}
            whileTap={{ scale: [1, 1.8], opacity: [0.8, 0], transition: { duration: 0.55, ease: 'easeOut' } }}
          />
          {/* Main bubble — pointer-events-none so the parent button receives the click on touch devices */}
          <span
            className="relative w-14 h-14 rounded-full bg-gradient-to-br from-primary via-primary/80 to-primary/40 flex items-center justify-center shadow-[0_8px_32px_hsl(var(--primary)/0.45),0_0_0_1px_hsl(var(--primary)/0.4)_inset] border border-primary/30 transition-all group-hover:shadow-[0_12px_36px_hsl(var(--primary)/0.6),0_0_0_1px_hsl(var(--primary)/0.6)_inset] pointer-events-none"
          >
            <span className="text-primary-foreground"><AlgoBotFace size={32} /></span>
            {hasUnread && (
              <span className={`absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-rose-500 ring-2 ring-background ${pageVisible ? 'animate-pulse' : ''}`} />
            )}
          </span>
        </motion.button>

      )}

      {/* One-time greeting bubble */}
      <AnimatePresence>
        {!open && showGreeting && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 300, damping: 24 }}
            data-ad-safe-zone="algobot-greeting"
            className={`fixed ${onChartsPage ? 'z-[131]' : 'z-[171]'} max-w-[230px]`}
            style={{
              right: 'calc(env(safe-area-inset-right, 0px) + 0.75rem)',
              bottom: onChartsPage
                ? 'calc(env(safe-area-inset-bottom, 0px) + 244px)'
                : 'calc(env(safe-area-inset-bottom, 0px) + 188px)',
            }}
          >
            <button
              onClick={() => { setShowGreeting(false); setOpen(true); }}
              className="relative block text-left rounded-2xl rounded-br-sm bg-background/95 backdrop-blur-xl border border-primary/30 shadow-[0_8px_28px_hsl(var(--primary)/0.35)] px-3 py-2 pr-7 text-foreground"
            >
              <div className="text-[11px] font-semibold text-primary mb-0.5">Algo Bot</div>
              <div className="text-xs text-foreground leading-snug">How may I help you today?</div>
              <span
                role="button"
                aria-label="Dismiss greeting"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowGreeting(false);
                  sessionStorage.setItem('algobot:greetingDismissed', '1');
                }}
                className="absolute top-1 right-1 p-0.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/60"
              >
                <X className="w-3 h-3" />
              </span>
              <span className="absolute -bottom-1 right-5 w-2.5 h-2.5 rotate-45 bg-background/95 border-r border-b border-primary/30" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <Suspense fallback={null}>
        <AlgoBotPanel open={open} onClose={() => setOpen(false)} />
      </Suspense>
    </>
  );
}

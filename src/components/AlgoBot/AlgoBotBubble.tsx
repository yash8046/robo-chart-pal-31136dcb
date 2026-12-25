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
const HIDDEN_ROUTES = ['/login', '/verify-email', '/auth', '/auth/callback', '/native-auth', '/reset-password', '/admin', '/charts', '/fno', '/mcx'];
const CHARTS_ROUTES: string[] = [];

export default function AlgoBotBubble() {
  const [open, setOpen] = useState(false);
  const [hasUnread, setHasUnread] = useState(false);
  const [showGreeting, setShowGreeting] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const location = useLocation();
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

  // Reading down a list: the button moves out of the way of the prices. Scrolling up, or a new page, brings it back.
  const [tucked, setTucked] = useState(false);
  useEffect(() => {
    setTucked(false);
    const last = new WeakMap<EventTarget, number>();
    const onScroll = (e: Event) => {
      const el = e.target === document ? document.scrollingElement : e.target as Element | null;
      if (!el) return;
      const top = el.scrollTop;
      const before = last.get(el);
      if (before === undefined) { last.set(el, top); return; }
      if (Math.abs(top - before) < 12) return;
      last.set(el, top);
      setTucked(top > before && top > 40);
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true });
  }, [location.pathname]);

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
          initial={{ scale: 0.6, opacity: 0 }}
          animate={tucked ? { scale: 0.8, opacity: 0, y: 24 } : { scale: 1, opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.22, 0.61, 0.36, 1] }}
          whileTap={{ scale: 0.92 }}
          data-hide-with-keyboard=""
          onClick={() => setOpen(true)}
          tabIndex={tucked ? -1 : 0}
          className={`fixed ${onChartsPage ? 'z-[130]' : 'z-[170]'} grid h-12 w-12 place-items-center rounded-full bg-primary text-primary-foreground shadow-[0_6px_20px_hsl(var(--primary)/0.35)] ${tucked ? 'pointer-events-none' : ''}`}
          style={{
            right: 'calc(env(safe-area-inset-right, 0px) + 0.75rem)',
            bottom: onChartsPage
              ? 'calc(env(safe-area-inset-bottom, 0px) + 176px)'
              : 'calc(env(safe-area-inset-bottom, 0px) + 88px)',
          }}
          aria-label="Open Algo Bot"
          // Native AdMob Native Ads render in an Android overlay ABOVE the
          // WebView, so no CSS z-index can beat them. Tagging the bubble as an
          // ad safe zone makes the native overlay clip itself (visually AND for
          // touch) around this element, so the bot stays visible + clickable.
          data-ad-safe-zone={tucked ? undefined : 'algobot'}
        >
          <AlgoBotFace size={28} />
          {hasUnread && <span className="absolute right-0 top-0 h-3 w-3 rounded-full bg-loss ring-2 ring-background" />}
        </motion.button>

      )}

      {/* One-time greeting bubble */}
      <AnimatePresence>
        {!open && !tucked && showGreeting && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 300, damping: 24 }}
            data-hide-with-keyboard=""
            data-ad-safe-zone="algobot-greeting"
            className={`fixed ${onChartsPage ? 'z-[131]' : 'z-[171]'} max-w-[230px]`}
            style={{
              right: 'calc(env(safe-area-inset-right, 0px) + 0.75rem)',
              bottom: onChartsPage
                ? 'calc(env(safe-area-inset-bottom, 0px) + 244px)'
                : 'calc(env(safe-area-inset-bottom, 0px) + 148px)',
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

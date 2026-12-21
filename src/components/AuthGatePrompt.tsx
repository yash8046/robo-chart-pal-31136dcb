import { useEffect, useState } from 'react';
import { LogIn, UserPlus } from 'lucide-react';
import { subscribeRequireAuth, setGuestMode, type RequireAuthDetail } from '@/lib/guestMode';
import { supabase } from '@/integrations/supabase/client';
import BrandLogo from '@/components/BrandLogo';
import BrandWordmark from '@/components/BrandWordmark';

/**
 * Global modal that appears when a guest tries to perform a gated action
 * (trades, AI, backtests, watchlist writes, etc.). It dispatches the user
 * to the auth screen on confirm.
 */
export default function AuthGatePrompt() {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<RequireAuthDetail>({});

  useEffect(() => {
    return subscribeRequireAuth((d) => {
      setDetail(d);
      setOpen(true);
    });
  }, []);

  // CRITICAL: auto-close the gate the moment a real session exists, otherwise
  // the z-[300] backdrop lingers above OnboardingFlow (also z-[300]) and
  // swallows every tap on Continue — the user can only recover by pull-to-refresh.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    supabase.auth.getSession().then(({ data }) => {
      if (!cancelled && data.session) setOpen(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      if (session) setOpen(false);
    });
    return () => { cancelled = true; sub.subscription.unsubscribe(); };
  }, [open]);

  if (!open) return null;

  const goAuth = () => {
    setGuestMode(false);
    setOpen(false);
    try {
      if (!window.location.hash.startsWith('#/auth')) {
        window.location.hash = '#/auth';
      }
      // Force a re-render of route tree by triggering hashchange.
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch {}
  };

  // A Supabase anonymous user already has a server session — they can trade
  // but can't use AI / upgrade until they attach an email. Show a "claim"
  // CTA instead of generic sign-in so it's clear their trades will carry.
  const isClaim = !!detail.claim;
  const title = isClaim
    ? (detail.feature ? `Claim your account to use ${detail.feature}` : 'Claim your account')
    : (detail.feature ? `Sign in to use ${detail.feature}` : 'Sign in required');
  const desc =
    detail.description ||
    (isClaim
      ? 'Add an email so your trades and watchlist carry over, and you can use AI insights and plan upgrades.'
      : 'This feature needs an account. Sign in to save data, run trades, and use AI insights.');
  const ctaLabel = isClaim ? 'Claim account with email' : 'Sign in / Create account';
  const CtaIcon = isClaim ? UserPlus : LogIn;

  return (
    <div
      className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={() => setOpen(false)}
      role="dialog"
      aria-modal="true"
      // Native ad overlays are real Android/iOS views ABOVE the WebView — no
      // z-index can beat them. This marker tells nativeAdOverlayVisibility to
      // hide every ad overlay while the gate is open (ads stay loaded).
      data-native-ad-blocker
    >
      <div
        className="w-full max-w-sm bg-card border border-border rounded-2xl p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-center gap-2 mb-4">
          <BrandLogo className="h-9 w-9 rounded-lg" />
          <BrandWordmark className="text-lg" />
        </div>
        <h3 className="text-base font-semibold text-foreground text-center mb-2">{title}</h3>
        <p className="text-sm text-muted-foreground text-center mb-6">{desc}</p>
        <div className="flex flex-col gap-2">
          <button
            onClick={goAuth}
            className="w-full py-3 bg-primary text-primary-foreground font-semibold rounded-lg hover:opacity-90 transition-opacity flex items-center justify-center gap-2 text-sm"
          >
            <CtaIcon className="w-4 h-4" />
            {ctaLabel}
          </button>
          <button
            onClick={() => setOpen(false)}
            className="w-full py-2.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            {isClaim ? 'Not now' : 'Keep browsing as guest'}
          </button>
        </div>
      </div>
    </div>
  );
}

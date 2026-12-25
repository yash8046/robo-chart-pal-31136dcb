import { Suspense, useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useLocation } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { toast } from 'sonner';
import AppSkeleton from '@/components/AppSkeleton';
import { lazyWithRetry } from '@/lib/lazyWithRetry';

// Someone who is signed in never sees these two, so they are not part of the start.
const AuthPage = lazyWithRetry(() => import('@/pages/AuthPage'));
const LandingPage = lazyWithRetry(() => import('@/pages/LandingPage'));

/**
 * Content routes that a visitor can land on directly from the website (SEO
 * pages, shared links, search results). These open in guest mode instead of a
 * login wall — a signed-out visitor should still see the chart they clicked.
 */
const PUBLIC_CONTENT_ROUTE = /^\/(stock|crypto|charts|indices|etf|learn|backtest)(\/|$)/i;

export default function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading, isGuest, enterGuestMode } = useAuth();
  const location = useLocation();
  const nudged = useRef(false);

  // "Open app" links from the public website carry ?app=1 — that visitor asked
  // for the app itself, so open it in guest mode instead of the landing page.
  const forceApp = (() => {
    try { return new URLSearchParams(window.location.search).get('app') === '1'; } catch { return false; }
  })();

  const deepLinkedContent = PUBLIC_CONTENT_ROUTE.test(location.pathname) || forceApp;
  const shouldAutoGuest = !loading && !user && !isGuest && deepLinkedContent;

  useEffect(() => {
    if (!shouldAutoGuest) return;
    // Tells GuidedTour to stay out of the way — this visitor asked for a
    // specific page, not the onboarding walkthrough.
    try { sessionStorage.setItem('algo_guest_deeplink', '1'); } catch {}
    enterGuestMode();
    if (!nudged.current) {
      nudged.current = true;
      toast('Browsing as guest', {
        description: 'Sign in to save your watchlist, trades and AI insights.',
        duration: 6000,
      });
    }
  }, [shouldAutoGuest, enterGuestMode]);

  if (loading) return <AppSkeleton />;

  // Guests can browse the app; gated actions prompt sign-in via requireAuth().
  if (!user && !isGuest) {
    // A link straight to a stock/crypto page opens in guest mode (effect above)
    // instead of flashing the login screen.
    if (deepLinkedContent) return <AppSkeleton />;
    // Show public landing page on web only (for Google verification + SEO).
    // Native app users go straight to splash/login.
    const isNative = Capacitor.isNativePlatform();
    return (
      <Suspense fallback={<AppSkeleton />}>
        {!isNative && location.pathname === '/' ? <LandingPage /> : <AuthPage />}
      </Suspense>
    );
  }

  return <>{children}</>;
}

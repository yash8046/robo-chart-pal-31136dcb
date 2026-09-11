import { lazy, Suspense, useEffect, useState } from 'react';
import { useOnboardingStatus } from '@/hooks/useOnboardingStatus';
import { useAuth } from '@/contexts/AuthContext';
import { setOnboardingActive } from '@/services/adDecisionEngine';
import { markRouteTransition } from '@/lib/adLifecycle';
import { syncAppOpenAdFree } from '@/lib/adService';

const OnboardingFlow = lazy(() => import('./OnboardingFlow'));

const TOUR_KEY = 'tour_completed_v7';

/**
 * Renders the first-time onboarding wizard above the app whenever the signed-in
 * user has not yet completed it. We additionally:
 *   • wait for the guided tour to finish before showing region selection
 *     (so the tour can introduce the app first)
 *   • flag the ad engine as "onboarding active" so no ads run while the user
 *     is in the welcome/region flow.
 *   • suppress the native App Open Ad — otherwise on Android (Capacitor) the
 *     OS-driven app-open interstitial can render over the wizard during cold
 *     start, making the onboarding screen appear frozen until the user
 *     pull-to-refreshes / dismisses.
 *   • force a clean remount per user (key={user.id}) so signing out of one
 *     account and into another never leaves stale `saving`/step state from
 *     the previous session — which was making the Continue button appear
 *     dead on the second user's first attempt.
 */
export default function OnboardingGate() {
  const { user } = useAuth();
  const { needsOnboarding, refetch } = useOnboardingStatus();
  const [tourDone, setTourDone] = useState<boolean>(
    () => !!localStorage.getItem(TOUR_KEY),
  );

  // Re-evaluate the tour flag whenever the signed-in user changes. The flag
  // is per-device (localStorage), so a second user on the same device should
  // not be forced through the tour again, but we still re-read it defensively
  // in case the previous session toggled it mid-flight.
  useEffect(() => {
    setTourDone(!!localStorage.getItem(TOUR_KEY));
  }, [user?.id]);

  // Poll for tour completion (the tour writes localStorage on finish).
  useEffect(() => {
    if (tourDone || !needsOnboarding) return;
    const id = window.setInterval(() => {
      if (localStorage.getItem(TOUR_KEY)) {
        setTourDone(true);
        window.clearInterval(id);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [tourDone, needsOnboarding]);

  // Suppress ads while onboarding (or while we're still waiting for the tour)
  // is pending — covers the entire pre-region-selection window.
  useEffect(() => {
    if (needsOnboarding) {
      document.body.classList.add('onboarding-flow-active');
      setOnboardingActive(true);
      markRouteTransition(0);
      // Block the native AppOpenAd from popping over the wizard on Android.
      syncAppOpenAdFree(true).catch(() => {});
      return () => {
        document.body.classList.remove('onboarding-flow-active');
        setOnboardingActive(false);
        markRouteTransition(300);
        syncAppOpenAdFree(false).catch(() => {});
      };
    }
  }, [needsOnboarding]);

  if (!needsOnboarding) return null;
  if (!tourDone) return null; // wait for the guided tour to complete first
  return (
    <Suspense fallback={null}>
      {/* key={user.id} guarantees a fresh component tree per account, so the
          new user never inherits the previous user's saving/step/profile
          state (which previously left the Continue button frozen). */}
      <OnboardingFlow key={user?.id || 'anon'} onComplete={refetch} />
    </Suspense>
  );
}

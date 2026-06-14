import { lazy, Suspense, useEffect, useState } from 'react';
import { useOnboardingStatus } from '@/hooks/useOnboardingStatus';
import { setOnboardingActive } from '@/services/adDecisionEngine';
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
 */
export default function OnboardingGate() {
  const { needsOnboarding, refetch } = useOnboardingStatus();
  const [tourDone, setTourDone] = useState<boolean>(
    () => !!localStorage.getItem(TOUR_KEY),
  );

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
      setOnboardingActive(true);
      // Block the native AppOpenAd from popping over the wizard on Android.
      syncAppOpenAdFree(true).catch(() => {});
      return () => {
        setOnboardingActive(false);
        syncAppOpenAdFree(false).catch(() => {});
      };
    }
  }, [needsOnboarding]);

  if (!needsOnboarding) return null;
  if (!tourDone) return null; // wait for the guided tour to complete first
  return (
    <Suspense fallback={null}>
      <OnboardingFlow onComplete={refetch} />
    </Suspense>
  );
}


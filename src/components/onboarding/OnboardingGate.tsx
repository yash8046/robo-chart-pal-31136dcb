import { lazy, Suspense } from 'react';
import { useOnboardingStatus } from '@/hooks/useOnboardingStatus';

const OnboardingFlow = lazy(() => import('./OnboardingFlow'));

/**
 * Renders the first-time onboarding wizard above the app whenever the signed-in
 * user has not yet completed it. Legacy accounts are auto-marked complete by
 * the migration, so this only shows for brand-new sign-ups.
 */
export default function OnboardingGate() {
  const { needsOnboarding, refetch } = useOnboardingStatus();
  if (!needsOnboarding) return null;
  return (
    <Suspense fallback={null}>
      <OnboardingFlow onComplete={refetch} />
    </Suspense>
  );
}

import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

/**
 * Tracks whether the signed-in user has completed the first-time onboarding
 * flow. Used by <OnboardingGate> to overlay the welcome wizard above the app
 * until they finish (or until the migration auto-marks legacy accounts done).
 */
export function useOnboardingStatus() {
  const { user, loading: authLoading } = useAuth();
  const [loading, setLoading] = useState(true);
  const [completed, setCompleted] = useState<boolean | null>(null);

  const refetch = useCallback(async () => {
    if (!user) {
      setCompleted(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data, error } = await (supabase as any)
      .from('profiles')
      .select('onboarding_completed')
      .eq('id', user.id)
      .maybeSingle();

    if (error) {
      console.warn('[onboarding] failed to load status', error);
      // Fail open — don't block the app if the lookup hiccups.
      setCompleted(true);
    } else if (!data) {
      // No profile row yet (race with the new-user trigger). Assume new user.
      setCompleted(false);
    } else {
      setCompleted(Boolean(data.onboarding_completed));
    }
    setLoading(false);
  }, [user]);

  useEffect(() => {
    if (authLoading) return;
    refetch();
  }, [authLoading, refetch]);

  return {
    loading: loading || authLoading,
    needsOnboarding: !!user && completed === false,
    refetch,
  };
}

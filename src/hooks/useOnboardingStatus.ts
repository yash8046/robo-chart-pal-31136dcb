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

    // 1. Primary lookup: profile row keyed by auth.uid().
    const { data, error } = await (supabase as any)
      .from('profiles')
      .select('onboarding_completed')
      .eq('id', user.id)
      .maybeSingle();

    if (error) {
      console.warn('[onboarding] failed to load status', error);
      // Fail open — don't block the app if the lookup hiccups.
      setCompleted(true);
      setLoading(false);
      return;
    }

    if (data?.onboarding_completed) {
      setCompleted(true);
      setLoading(false);
      return;
    }

    // 2. Defensive check: the auth account may have been re-created (e.g. a
    //    Google account was deleted and re-linked, or the profile row was
    //    keyed under a previous auth id). If ANY profile with the same email
    //    is already onboarded, we must NOT drag the user back through the
    //    wizard — that would overwrite their real profile and reset progress.
    const email = user.email?.trim().toLowerCase();
    if (email) {
      const { data: byEmail, error: emailErr } = await (supabase as any)
        .from('profiles')
        .select('id, onboarding_completed')
        .ilike('email', email)
        .eq('onboarding_completed', true)
        .limit(1);
      if (!emailErr && Array.isArray(byEmail) && byEmail.length > 0) {
        const existingId = byEmail[0].id as string | undefined;
        if (existingId && existingId !== user.id) {
          console.warn(
            '[onboarding] auth id mismatch for existing account — blocking wizard',
            { authId: user.id, profileId: existingId, email },
          );
        }
        setCompleted(true);
        setLoading(false);
        return;
      }
    }

    if (!data) {
      // Genuinely no profile row and no matching email — new user.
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

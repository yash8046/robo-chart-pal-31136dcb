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
    //    RLS hides other users' profile rows from the client, so we go
    //    through a SECURITY DEFINER RPC that only ever answers about the
    //    caller's OWN email.
    const email = user.email?.trim().toLowerCase();
    if (email) {
      const { data: alreadyOnboarded, error: rpcErr } = await (supabase as any).rpc(
        'email_has_onboarded_profile',
        { _email: email },
      );
      if (!rpcErr && alreadyOnboarded === true) {
        console.warn(
          '[onboarding] existing onboarded profile detected for this email — blocking wizard',
          { authId: user.id, email },
        );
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

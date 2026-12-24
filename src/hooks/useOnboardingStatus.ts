import { useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { usesLocalIosPreferences } from '@/lib/iosPrivacy';

const RETRY_DELAYS_MS = [1000, 3000, 8000, 15000];

/**
 * Tracks whether the signed-in user has completed the first-time onboarding
 * flow. Used by <OnboardingGate> to overlay the welcome wizard above the app
 * until they finish.
 *
 * Fails CLOSED: a failed lookup never counts as "completed" (that silently let
 * unfinished accounts into the app). It retries with backoff and re-checks
 * whenever the app returns to the foreground.
 */
export function useOnboardingStatus() {
  const { user, session, loading: authLoading } = useAuth();
  // Account restored offline: without a session the lookup would run as a
  // visitor, find no profile and open the wizard for an onboarded user.
  const unconfirmed = !!user && session === null;
  const [loading, setLoading] = useState(true);
  const [completed, setCompleted] = useState<boolean | null>(null);
  const retryTimer = useRef<number | null>(null);
  const attempt = useRef(0);

  const refetch = useCallback(async () => {
    if (retryTimer.current) { window.clearTimeout(retryTimer.current); retryTimer.current = null; }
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
      console.warn('[onboarding] failed to load status — retrying', error);
      const delay = RETRY_DELAYS_MS[Math.min(attempt.current, RETRY_DELAYS_MS.length - 1)];
      attempt.current += 1;
      retryTimer.current = window.setTimeout(() => { void refetch(); }, delay);
      // Keep the previous known value; unknown stays unknown (not "completed").
      setLoading(false);
      return;
    }
    attempt.current = 0;

    // No iOS demographic wizard. The server still records the minimal setup
    // flag so existing practice/replay authorization stays fail-closed.
    if (usesLocalIosPreferences() && !data?.onboarding_completed) {
      const { error: setupError } = await supabase.rpc('complete_minimal_account_setup');
      if (setupError) {
        const delay = RETRY_DELAYS_MS[Math.min(attempt.current, RETRY_DELAYS_MS.length - 1)];
        attempt.current += 1;
        retryTimer.current = window.setTimeout(() => { void refetch(); }, delay);
        setLoading(false);
        return;
      }
      setCompleted(true);
      setLoading(false);
      return;
    }

    if (data?.onboarding_completed) {
      setCompleted(true);
      setLoading(false);
      return;
    }

    // Re-created auth account whose email already has an onboarded profile:
    // don't drag that person back through the wizard.
    const email = user.email?.trim().toLowerCase();
    if (email) {
      const { data: alreadyOnboarded, error: rpcErr } = await (supabase as any).rpc(
        'email_has_onboarded_profile',
        { _email: email },
      );
      if (!rpcErr && alreadyOnboarded === true) {
        setCompleted(true);
        setLoading(false);
        return;
      }
    }

    setCompleted(false);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    if (authLoading || unconfirmed) return;
    attempt.current = 0;
    refetch();
    return () => { if (retryTimer.current) window.clearTimeout(retryTimer.current); };
  }, [authLoading, unconfirmed, refetch]);

  // Re-check on foreground: long-lived sessions must not keep a stale answer.
  useEffect(() => {
    if (!user || unconfirmed) return;
    const onVis = () => { if (!document.hidden && completed !== true) void refetch(); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [user, unconfirmed, completed, refetch]);

  return {
    loading: loading || authLoading || (!!user && completed === null),
    needsOnboarding: !!user && completed === false,
    refetch,
  };
}

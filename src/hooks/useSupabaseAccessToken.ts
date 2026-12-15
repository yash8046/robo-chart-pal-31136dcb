// Returns the current Supabase user's access token, or null when signed
// out / still loading. Used by WebSocket clients that have to put auth
// in the URL (browsers can't set custom headers on `new WebSocket()`),
// so the server can resolve a signed-in pro user's tier instead of
// falling through to the guest cadence floor.
//
// The token updates on sign-in, sign-out, and refresh; the hook re-renders
// on each so every consumer's effect re-fires with the fresh value.

import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export function useSupabaseAccessToken(): string | null {
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    // Seed from the cached session so the first render after mount has
    // the token available — the onAuthStateChange event below wouldn't
    // fire until an actual sign-in / refresh happens.
    supabase.auth.getSession().then(({ data }) => {
      if (!cancelled) setToken(data.session?.access_token ?? null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setToken(session?.access_token ?? null);
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  return token;
}

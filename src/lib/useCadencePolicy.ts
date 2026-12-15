// Single source of truth for per-user market-data refresh cadence.
// Mirrors ZeroStake's `refreshIntervalInSecs` pattern — the server
// decides the numbers and the client reads them once per session.
//
// Guest / Free     → 5000 ms HTTP poll, no WebSocket streaming
// Pro   / Elite    →  400 ms (2.5 Hz), WebSocket streaming allowed
//
// Replaces client-hardcoded cadence constants in F&O stream code
// paths. Existing client-tiered `chainPollSeconds` + `advanced`
// continues to work as a per-component fallback; this hook is the
// authoritative answer whenever one is needed.

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

export interface CadencePolicy {
  tier: 'guest' | 'free' | 'pro';
  quoteIntervalMs: number;
  chainIntervalMs: number;
  futuresIntervalMs: number;
  streamingAllowed: boolean;
}

export const GUEST_CADENCE_POLICY: CadencePolicy = Object.freeze({
  tier: 'guest',
  quoteIntervalMs: 5000,
  chainIntervalMs: 5000,
  futuresIntervalMs: 5000,
  streamingAllowed: false,
});

/** Returns the authoritative per-user cadence policy. Falls back to
 *  the guest policy when the user is signed out, offline, or the
 *  endpoint fails — degraded cadence is safer than no cadence. */
export function useCadencePolicy(): CadencePolicy {
  const { user, isGuest } = useAuth();
  const authed = !!user && !isGuest;
  const { data } = useQuery({
    queryKey: ['user-cadence-policy', authed ? user!.id : 'guest'],
    staleTime: 5 * 60_000,
    refetchInterval: false,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<CadencePolicy> => {
      if (!authed) return GUEST_CADENCE_POLICY;
      try {
        const { data, error } = await supabase.functions.invoke<CadencePolicy>('user-cadence-policy', { method: 'GET' });
        if (error || !data) return GUEST_CADENCE_POLICY;
        return data;
      } catch {
        return GUEST_CADENCE_POLICY;
      }
    },
  });
  return data ?? GUEST_CADENCE_POLICY;
}

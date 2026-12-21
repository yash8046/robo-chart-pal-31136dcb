// Single choke-point for every AI edge-function invocation so anonymous
// (guest) users can't spend credits before they've claimed their account.
// Callers should early-return when this returns false — the prompt handles
// itself and the caller doesn't need to render its own message.
//
// Example:
//   if (!gateAi('AI Insight')) return;
//   const { data } = await supabase.functions.invoke('ai-analysis', {...});
//
// Pure guest (no server session) and Supabase anonymous users both get the
// "claim account" modal via requireClaimedAccount(); real signed-in users
// pass through transparently.

import { requireClaimedAccount } from '@/lib/guestMode';

export function gateAi(feature: string, description?: string): boolean {
  return requireClaimedAccount(
    feature,
    description ?? 'AI insights need a claimed account so your credits and history stay with you across devices.',
  );
}

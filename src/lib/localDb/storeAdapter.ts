// Store adapter — picks between the local Dexie backend and the
// Supabase edge function at call time. Keeps the branch-on-plan
// logic in one place so trading stores don't scatter `if (isGuest)`
// checks across every mutation.
//
// Rules (from docs/41-monetization-rewrite-plan.md):
//   Guest / Free  → local Dexie, no network
//   Pro   / Elite → server Supabase, cloud-synced
//
// Plan resolves via `effectivePlanFor()` — reads the cached
// subscription row written by useSubscription. Returning a stale
// guest verdict is safe (orders go to Dexie, which then migrates up
// on next upgrade sync); returning a stale pro verdict is unsafe
// (orders go to the server and skip local mirror), so when unsure
// we default to local.

import { isGuestMode } from '@/lib/guestMode';
import { supabase } from '@/integrations/supabase/client';

export type LocalPlanTier = 'guest' | 'free' | 'paid';

/** Returns 'paid' only when the user has an active Pro or Elite plan.
 *  Everything else (guest, free, trial, unknown, lapsed) is local. */
export async function effectivePlanFor(user_id: string | null): Promise<LocalPlanTier> {
  if (!user_id || isGuestMode()) return 'guest';
  try {
    const { data } = await supabase
      .from('user_subscriptions')
      .select('plan,billing_cycle_end')
      .eq('user_id', user_id)
      .maybeSingle();
    const plan = data?.plan as string | null | undefined;
    const end = data?.billing_cycle_end ? new Date(data.billing_cycle_end as string) : null;
    const expired = end !== null && end.getTime() <= Date.now();
    if (!expired && (plan === 'trader' || plan === 'pro')) return 'paid';
    return 'free';
  } catch {
    return 'free';
  }
}

/** Cheap synchronous check: is the user currently in local-only mode?
 *  Caller is responsible for passing the plan string from useSubscription,
 *  or null if they already know it's a guest. */
export function isLocalOnlyPlan(plan: string | null | undefined): boolean {
  if (isGuestMode()) return true;
  // Starter is 'starter' in PLAN_LIMITS; anything other than pro/elite is free
  return plan !== 'trader' && plan !== 'pro';
}

/**
 * Context-free tracking counter bump.
 *
 * Some tracking call-sites (list cards, toggles, one-off handlers) sit outside
 * the gamification provider tree or don't want a hook dependency. This helper
 * resolves the signed-in user lazily and increments the same user-scoped
 * counter that `trackFeatureUse` writes, so achievement progress stays in sync.
 */
import { supabase } from '@/integrations/supabase/client';
import { incrementUserCounter, setUserCounterMax, type TrackingKey } from '@/lib/userLocalStorage';

async function currentUserId(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.user?.id ?? null;
  } catch {
    return null;
  }
}

/** Fire-and-forget increment of a tracking counter. */
export function bumpCounter(key: TrackingKey): void {
  void (async () => {
    const userId = await currentUserId();
    if (!userId) return;
    incrementUserCounter(userId, key);
  })();
}

/** Fire-and-forget "at least this many" sync (for server-derived totals). */
export function syncCounterMax(key: TrackingKey, value: number): void {
  if (!Number.isFinite(value) || value <= 0) return;
  void (async () => {
    const userId = await currentUserId();
    if (!userId) return;
    setUserCounterMax(userId, key, value);
  })();
}

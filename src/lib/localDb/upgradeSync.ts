// Upgrade sync. When a guest or free user upgrades to a paid plan,
// this runs once per browser and lifts the local Dexie state to the
// cloud. After a successful call, local writes stop and the store
// branch in tradingStore flips back to the Supabase path.
//
// Trigger: useUpgradeSync() in a mount effect on any paid-only screen,
// plus a one-shot in useSubscription when `plan` changes from a non-
// paid value to pro/elite.
//
// Idempotency: the migration_key is stored both server-side
// (user_migrations unique index) AND client-side (localStorage flag).
// Both guards deliberate — server protects against a retry burst, client
// protects against a wasted network round-trip.
//
// Conflict resolution lives in the SQL function
// (migrate_local_trading_data): cloud wins for positions, local wins
// for watchlist, balance uses max(local, cloud). Nothing to decide
// client-side.

import { useEffect, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useSubscription } from '@/hooks/useSubscription';
import {
  exportLocalStateForSync,
  rewriteLocalUserId,
} from './tradingRepo';
import { GUEST_USER_ID } from './schema';

type SyncResult =
  | { status: 'skipped'; reason: string }
  | { status: 'success'; positions_new: number; trades_new: number; watchlist_upserts: number }
  | { status: 'duplicate' }
  | { status: 'failed'; error: string };

const MIGRATION_FLAG_PREFIX = 'algoinsight.local_sync_done:';

function migrationFlagKey(userId: string): string {
  return `${MIGRATION_FLAG_PREFIX}${userId}`;
}

function hasSyncedLocally(userId: string): boolean {
  try { return localStorage.getItem(migrationFlagKey(userId)) === '1'; }
  catch { return false; }
}

function markSyncedLocally(userId: string): void {
  try { localStorage.setItem(migrationFlagKey(userId), '1'); } catch {}
}

/** Collect the user's local Dexie rows (under GUEST_USER_ID first,
 *  then under their real uid if any) and POST them to
 *  migrate-local-data. Returns a status the caller can log but
 *  doesn't throw — upgrade sync failing shouldn't block the upgrade
 *  itself. */
export async function runUpgradeSync(userId: string): Promise<SyncResult> {
  if (!userId) return { status: 'skipped', reason: 'no_user_id' };
  if (hasSyncedLocally(userId)) return { status: 'skipped', reason: 'already_synced_local_flag' };

  // Merge rows that may live under either key: a brand-new signup
  // started as a guest and then signed in, so their rows are under
  // GUEST_USER_ID; a seasoned user who downgraded then upgraded may
  // have rows under their real uid already. Either way we collect
  // both buckets.
  const [guestState, userState] = await Promise.all([
    exportLocalStateForSync(GUEST_USER_ID),
    exportLocalStateForSync(userId),
  ]);
  const positions = [...guestState.positions, ...userState.positions];
  const trades = [...guestState.trades, ...userState.trades];
  const watchlist = [...guestState.watchlist, ...userState.watchlist];
  const balance = userState.balance ?? guestState.balance ?? null;

  if (positions.length === 0 && trades.length === 0 && watchlist.length === 0 && !balance) {
    markSyncedLocally(userId);
    return { status: 'skipped', reason: 'nothing_to_sync' };
  }

  const migration_key = `local-sync:${userId}:${balance?.updated_at ?? new Date().toISOString()}`;

  try {
    const { data, error } = await supabase.functions.invoke('migrate-local-data', {
      body: { migration_key, balance, positions, trades, watchlist },
    });
    if (error) {
      console.warn('[upgrade-sync] edge function failed', error.message);
      return { status: 'failed', error: error.message };
    }
    if (data?.result === 'duplicate') {
      // Server already has this migration — mark locally so we stop
      // posting on every mount.
      markSyncedLocally(userId);
      await rewriteLocalUserId(GUEST_USER_ID, userId);
      return { status: 'duplicate' };
    }
    if (data?.result === 'success') {
      markSyncedLocally(userId);
      // Rewrite any guest-keyed rows under the real uid so subsequent
      // local reads stay consistent (even though the store now reads
      // cloud, we keep Dexie as a cache).
      await rewriteLocalUserId(GUEST_USER_ID, userId);
      return {
        status: 'success',
        positions_new: Number(data.positions_new ?? 0),
        trades_new: Number(data.trades_new ?? 0),
        watchlist_upserts: Number(data.watchlist_upserts ?? 0),
      };
    }
    return { status: 'failed', error: String(data?.error ?? 'unknown') };
  } catch (err) {
    console.warn('[upgrade-sync] exception', err);
    return { status: 'failed', error: (err as Error)?.message ?? 'exception' };
  }
}

/** React hook: fire runUpgradeSync once per session when a signed-in
 *  user becomes paid. Safe to mount from anywhere; uses a ref guard so
 *  it only fires once per page-load. */
export function useUpgradeSync(): void {
  const { user } = useAuth();
  const { plan } = useSubscription();
  const firedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!user?.id) return;
    const isPaid = plan === 'trader' || plan === 'pro';
    if (!isPaid) return;
    if (firedRef.current === user.id) return;
    if (hasSyncedLocally(user.id)) {
      firedRef.current = user.id;
      return;
    }
    firedRef.current = user.id;
    runUpgradeSync(user.id).then((result) => {
      if (result.status === 'success') {
        const { positions_new, trades_new } = result;
        if (positions_new + trades_new > 0) {
          console.info(`[upgrade-sync] migrated ${positions_new} positions + ${trades_new} trades to cloud`);
        }
      }
    });
  }, [user?.id, plan]);
}

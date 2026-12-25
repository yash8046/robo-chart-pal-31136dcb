// Moves an account's on-device paper trades to the cloud, once per account and browser:
// when it gets a paid plan, or before its first server order (limit, bracket, SIP).
//
// Safe to repeat: the server keeps the migration key (user_migrations), and a local
// flag saves the request. migrate_local_trading_data adds the trades and holdings and
// applies the change in cash since the start, so nothing the cloud account has is lost.

import { supabase } from '@/integrations/supabase/client';
import {
  DEFAULT_INITIAL_BALANCE_INR,
  exportLocalStateForSync,
  listLocalPositions,
  placeLocalMarketBuy,
  rewriteLocalUserId,
} from './deviceRepo';
import { LEDGER_UNAVAILABLE, rememberCloudLedger, tradingLedger } from './storeAdapter';
import { GUEST_USER_ID } from './guestId';

type SyncResult =
  | { status: 'skipped'; reason: string }
  | { status: 'success'; positions_new: number; trades_new: number; watchlist_upserts: number }
  | { status: 'duplicate' }
  | { status: 'failed'; error: string };

const MIGRATION_FLAG_PREFIX = 'algoinsight.local_sync_done:';

function migrationFlagKey(userId: string): string {
  return `${MIGRATION_FLAG_PREFIX}${userId}`;
}

export function hasSyncedLocally(userId: string): boolean {
  try { return localStorage.getItem(migrationFlagKey(userId)) === '1'; }
  catch { return false; }
}

function markSyncedLocally(userId: string): void {
  try { localStorage.setItem(migrationFlagKey(userId), '1'); } catch {}
}

/** The cloud account has no short positions, so open ones are closed at their last price first. */
async function closeLocalShorts(userId: string): Promise<void> {
  for (const p of await listLocalPositions(userId, 'stock')) {
    if (p.side !== 'short') continue;
    await placeLocalMarketBuy({
      user_id: userId, market: 'stock', symbol: p.symbol, yahoo_symbol: p.yahoo_symbol, stock_name: p.stock_name,
      price: p.current_price > 0 ? p.current_price : p.entry_price, quantity: p.quantity, currency: p.currency,
      product: 'intraday', trade_id: crypto.randomUUID(), position_id: crypto.randomUUID(),
    });
  }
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
  try {
    await closeLocalShorts(GUEST_USER_ID);
    await closeLocalShorts(userId);
  } catch (err) {
    return { status: 'failed', error: (err as Error)?.message ?? 'open short positions' };
  }
  const [guestState, userState] = await Promise.all([
    exportLocalStateForSync(GUEST_USER_ID),
    exportLocalStateForSync(userId),
  ]);
  const positions = [...guestState.positions, ...userState.positions];
  const trades = [...guestState.trades, ...userState.trades];
  const watchlist = [...guestState.watchlist, ...userState.watchlist];
  const balances = [guestState, userState].filter((s) => s.trades.length || s.positions.length)
    .flatMap((s) => (s.balance ? [s.balance] : []));
  const balance = balances.length ? {
    initial_balance: DEFAULT_INITIAL_BALANCE_INR,
    balance: DEFAULT_INITIAL_BALANCE_INR + balances.reduce((sum, b) => sum + b.balance - b.initial_balance, 0),
    locked_balance: balances.reduce((sum, b) => sum + b.locked_balance, 0),
    updated_at: balances.map((b) => b.updated_at).sort().at(-1),
  } : null;

  if (positions.length === 0 && trades.length === 0 && watchlist.length === 0) {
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

/**
 * Limit, bracket and SIP orders run on the server and need the account's cash and
 * holdings there. Throws when the account cannot be moved, so no order is placed
 * against a balance the user does not see.
 */
export async function moveToCloudLedger(userId: string): Promise<void> {
  if (await tradingLedger(userId) === 'cloud') return;
  const result = await runUpgradeSync(userId);
  if (result.status === 'failed') throw new Error(LEDGER_UNAVAILABLE);
  rememberCloudLedger(userId);
}

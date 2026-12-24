import { isGuestMode } from '@/lib/guestMode';
import { supabase } from '@/integrations/supabase/client';

/**
 * Where an account's paper trades live. Stocks and crypto share one balance, so both
 * stores must ask here and never decide by themselves.
 *
 *   Guests, and free accounts that never traded in the cloud  → on this device
 *   Every paid plan (Basic included, like can_cloud_sync() on the server), and
 *   every account that already has cloud trades, orders or SIPs → in the cloud
 *
 * The second half keeps the portfolios free accounts built before on-device trading.
 */
export type Ledger = 'device' | 'cloud';

export const LEDGER_UNAVAILABLE = 'Could not reach your account. Check your connection and try again.';

const CLOUD_FLAG = 'algoinsight.cloud_ledger:';
const CLOUD_RECORDS = ['paper_trades', 'paper_positions', 'sip_plans', 'limit_orders', 'crypto_limit_orders'];
let checkedWithoutRecords: string | null = null;

/** An account never leaves the cloud once it is there. */
export function rememberCloudLedger(userId: string): void {
  try { localStorage.setItem(CLOUD_FLAG + userId, '1'); } catch { /* asked again next time */ }
}

function isKnownCloud(userId: string): boolean {
  try { return localStorage.getItem(CLOUD_FLAG + userId) === '1'; } catch { return false; }
}

/** Throws when the account cannot be checked: guessing would put a trade in the wrong place. */
export async function tradingLedger(userId: string | null): Promise<Ledger> {
  if (isGuestMode()) return 'device';
  if (!userId) throw new Error(LEDGER_UNAVAILABLE);
  if (isKnownCloud(userId)) return 'cloud';

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the loop over CLOUD_RECORDS is too deep for the generated types
  const db = supabase as any;
  const { data, error } = await db.from('user_subscriptions').select('plan').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(LEDGER_UNAVAILABLE);
  let cloud = !!data?.plan && data.plan !== 'starter';

  if (!cloud && checkedWithoutRecords !== userId) {
    const found = await Promise.all(CLOUD_RECORDS.map((table) => db.from(table).select('id').eq('user_id', userId).limit(1)));
    if (found.some((r) => r.error)) throw new Error(LEDGER_UNAVAILABLE);
    cloud = found.some((r) => r.data?.length);
    if (!cloud) checkedWithoutRecords = userId;
  }

  if (cloud) rememberCloudLedger(userId);
  return cloud ? 'cloud' : 'device';
}

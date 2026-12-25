import { supabase } from '@/integrations/supabase/client';
import { setActiveCurrency } from '@/lib/exchangeRate';
import { readDevice, writeDevice } from '@/lib/deviceCache';
import { useTradingStore } from '@/stores/tradingStore';
import { readIosPreferences, saveIosPreferences, usesLocalIosPreferences, type IosDevicePreferences } from '@/lib/iosPrivacy';

export type AccountRegion = 'INDIA' | 'GLOBAL';

// The generated types do not know every column that is read here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const profiles = () => (supabase as any).from('profiles');

/**
 * The account region is the ONLY thing that decides the display currency for
 * a signed-in user: India accounts always see ₹, Global accounts see $.
 * Viewing a US stock, switching the market tab or a stale saved value must
 * never change it.
 */
export function currencyForRegion(region: string | null | undefined): 'INR' | 'USD' {
  return String(region || '').toUpperCase() === 'GLOBAL' ? 'USD' : 'INR';
}

/**
 * iOS keeps region on the device, but accounts created before that change
 * already chose a region on the server. Read it once (read-only, never
 * uploads) and keep it locally, so Global accounts don't silently become India.
 * Network failures leave the flag unset so the import retries next time.
 */
export async function ensureIosRegionImported(userId: string): Promise<IosDevicePreferences> {
  const local = readIosPreferences(userId);
  if (local.user_region || local.server_region_checked) return local;
  try {
    const { data, error } = await profiles()
      .select('user_region, region_chosen_at')
      .eq('id', userId)
      .maybeSingle();
    if (error) return local;
    const region = data?.user_region === 'GLOBAL' || data?.user_region === 'INDIA' ? data.user_region : undefined;
    const patch: IosDevicePreferences = { server_region_checked: true };
    if (region) {
      patch.user_region = region;
      patch.display_currency = currencyForRegion(region);
      if (data?.region_chosen_at) patch.region_chosen_at = String(data.region_chosen_at);
    }
    saveIosPreferences(userId, patch);
    return readIosPreferences(userId);
  } catch { return local; }
}

// ── One shared copy of the account region ──────────────────────────────────
// Every screen reads the same copy: the device's at once, then the server's.

export type NotificationMarket = 'IN_STOCKS' | 'US_STOCKS' | 'CRYPTO';
export interface AccountRegionState {
  user_region: AccountRegion;
  display_currency: 'INR' | 'USD';
  region_chosen_at: string | null;
  notification_markets: NotificationMarket[];
  notification_timezone: string;
}
type Snapshot = { userId: string | null; state: AccountRegionState; confirmed: boolean };

export const DEFAULT_ACCOUNT_REGION: AccountRegionState = {
  user_region: 'INDIA', display_currency: 'INR', region_chosen_at: null, notification_markets: [], notification_timezone: 'Asia/Kolkata',
};
const deviceKey = (userId: string) => `algoinsight:region:${userId}`;

let snapshot: Snapshot = { userId: null, state: DEFAULT_ACCOUNT_REGION, confirmed: false };
const listeners = new Set<() => void>();
/** Counts the choices made on this device. An answer to a question asked before the last choice is dropped. */
let choices = 0;
let pending: { userId: string; read: Promise<void> } | null = null;

export const subscribeAccountRegion = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const accountRegionSnapshot = () => snapshot;

/** The region last seen for this account on this device. */
export function savedAccountRegion(userId: string): AccountRegionState | null {
  const saved = readDevice<Partial<AccountRegionState>>(deviceKey(userId));
  return saved?.user_region ? { ...DEFAULT_ACCOUNT_REGION, ...saved, display_currency: currencyForRegion(saved.user_region) } : null;
}

function publish(userId: string, state: AccountRegionState, confirmed: boolean) {
  const isNew = snapshot.userId !== userId || snapshot.state.user_region !== state.user_region;
  snapshot = { userId, state, confirmed };
  setActiveCurrency(state.display_currency);
  // An India account starts on the Indian market. A Global account holds both kinds of shares, so its
  // market stays as it is: forcing US made plain Indian symbols look like US tickers.
  if (isNew && state.user_region === 'INDIA') useTradingStore.setState({ marketRegion: 'IN' });
  listeners.forEach(l => l());
}

async function readRegion(userId: string): Promise<void> {
  if (usesLocalIosPreferences()) {
    const local = await ensureIosRegionImported(userId);
    publish(userId, {
      ...DEFAULT_ACCOUNT_REGION, ...local,
      display_currency: currencyForRegion(local.user_region),
      region_chosen_at: local.region_chosen_at || 'device-default',
    }, true);
    return;
  }
  const saved = savedAccountRegion(userId);
  if (saved && snapshot.userId !== userId) publish(userId, saved, false);
  const asked = choices;
  const { data, error } = await profiles()
    .select('user_region, display_currency, region_chosen_at, notification_markets, notification_timezone')
    .eq('id', userId)
    .maybeSingle();
  // Offline is not "India": keep what is shown. And a choice made meanwhile is newer than this answer.
  if (error || asked !== choices) return;
  const user_region: AccountRegion = data?.user_region === 'GLOBAL' ? 'GLOBAL' : 'INDIA';
  const state: AccountRegionState = {
    user_region,
    display_currency: currencyForRegion(user_region),
    region_chosen_at: data?.region_chosen_at ?? null,
    notification_markets: data?.notification_markets || [],
    notification_timezone: data?.notification_timezone || 'Asia/Kolkata',
  };
  if (data) writeDevice(deviceKey(userId), state);
  publish(userId, state, true);
  if (data && data.display_currency !== state.display_currency) {
    await profiles().update({ display_currency: state.display_currency }).eq('id', userId);
  }
}

/** Reads the region from the server. Callers that ask at the same time share one request. */
export function loadAccountRegion(userId: string): Promise<void> {
  if (pending?.userId === userId) return pending.read;
  const entry = { userId, read: readRegion(userId).catch(() => {}).finally(() => { if (pending === entry) pending = null; }) };
  pending = entry;
  return entry.read;
}

/** Applies a choice at once and saves it. When it cannot be saved, the old values return and it throws. */
export async function changeAccountRegion(userId: string, patch: Partial<AccountRegionState>): Promise<void> {
  const before = snapshot.userId === userId ? snapshot.state : savedAccountRegion(userId) ?? DEFAULT_ACCOUNT_REGION;
  const next = { ...before, ...patch };
  next.display_currency = currencyForRegion(next.user_region);
  if (usesLocalIosPreferences()) {
    saveIosPreferences(userId, { ...patch, region_chosen_at: patch.region_chosen_at || before.region_chosen_at || 'device-default' });
    publish(userId, next, true);
    return;
  }
  const mine = ++choices;
  pending = null;
  publish(userId, next, true);
  const { error } = await profiles().update({ ...patch, display_currency: next.display_currency }).eq('id', userId);
  if (error) {
    if (mine === choices) publish(userId, before, true);
    throw new Error(error.message || 'Not saved');
  }
  writeDevice(deviceKey(userId), next);
}

/**
 * Re-applies the account's currency from the saved profile. Runs on cold start
 * (including opening straight into a stock from a notification) and on resume,
 * so no screen can be left showing the wrong currency.
 */
export const syncAccountCurrency = loadAccountRegion;

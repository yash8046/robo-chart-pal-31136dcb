import { supabase } from '@/integrations/supabase/client';
import { setActiveCurrency } from '@/lib/exchangeRate';
import { readIosPreferences, saveIosPreferences, usesLocalIosPreferences, type IosDevicePreferences } from '@/lib/iosPrivacy';

export type AccountRegion = 'INDIA' | 'GLOBAL';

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
    const { data, error } = await (supabase as any)
      .from('profiles')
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

/**
 * Re-applies the account's currency from the saved profile. Runs on cold start
 * (including opening straight into a stock from a notification) and on resume,
 * so no screen can be left showing the wrong currency.
 */
export async function syncAccountCurrency(userId: string): Promise<void> {
  if (usesLocalIosPreferences()) {
    setActiveCurrency(currencyForRegion((await ensureIosRegionImported(userId)).user_region));
    return;
  }
  try {
    const { data, error } = await (supabase as any)
      .from('profiles')
      .select('user_region')
      .eq('id', userId)
      .maybeSingle();
    if (error) return;
    setActiveCurrency(currencyForRegion(data?.user_region));
  } catch { /* keep current value on network failure */ }
}

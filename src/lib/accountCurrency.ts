import { supabase } from '@/integrations/supabase/client';
import { setActiveCurrency } from '@/lib/exchangeRate';
import { readIosPreferences, usesLocalIosPreferences } from '@/lib/iosPrivacy';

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
 * Re-applies the account's currency from the saved profile. Runs on cold start
 * (including opening straight into a stock from a notification) and on resume,
 * so no screen can be left showing the wrong currency.
 */
export async function syncAccountCurrency(userId: string): Promise<void> {
  if (usesLocalIosPreferences()) {
    setActiveCurrency(currencyForRegion(readIosPreferences(userId).user_region));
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

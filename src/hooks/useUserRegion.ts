import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { usesLocalIosPreferences } from '@/lib/iosPrivacy';
import {
  accountRegionSnapshot, changeAccountRegion, currencyForRegion, DEFAULT_ACCOUNT_REGION, loadAccountRegion, savedAccountRegion, subscribeAccountRegion,
  type AccountRegion, type AccountRegionState, type NotificationMarket,
} from '@/lib/accountCurrency';

export type UserRegion = AccountRegion;
export type { NotificationMarket };

/** The account's region, currency and notification choices. All screens share one copy (lib/accountCurrency). */
export function useUserRegion() {
  const userId = useAuth().user?.id;
  const shared = useSyncExternalStore(subscribeAccountRegion, accountRegionSnapshot, accountRegionSnapshot);
  const saved = useMemo(() => (userId ? savedAccountRegion(userId) : null), [userId]);
  const mine = shared.userId === userId ? shared : null;
  const state = (userId && mine?.state) || saved || DEFAULT_ACCOUNT_REGION;

  const refresh = useCallback(async () => { if (userId) await loadAccountRegion(userId); }, [userId]);

  useEffect(() => {
    if (accountRegionSnapshot().userId !== userId || !accountRegionSnapshot().confirmed) void refresh();
    window.addEventListener('ios-device-preferences-updated', refresh);
    return () => window.removeEventListener('ios-device-preferences-updated', refresh);
  }, [refresh, userId]);

  const update = useCallback(async (patch: Partial<AccountRegionState>) => {
    if (userId) await changeAccountRegion(userId, patch);
  }, [userId]);

  const completeRegionSelection = useCallback(async (region: UserRegion, markets: NotificationMarket[]) => {
    if (!userId) return;
    const choice = { user_region: region, display_currency: currencyForRegion(region), region_chosen_at: new Date().toISOString(), notification_markets: markets };
    if (usesLocalIosPreferences()) { await update(choice); return; }
    // BUG-10 fix: respect the user's actual device timezone instead of hardcoding
    // NY/Kolkata. A Global user in London or an India user in Singapore should
    // get notifications at their local times, not arbitrarily ET/IST.
    let tz: string;
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone
        || (region === 'GLOBAL' ? 'America/New_York' : 'Asia/Kolkata');
    } catch {
      tz = region === 'GLOBAL' ? 'America/New_York' : 'Asia/Kolkata';
    }
    // Normalize legacy IANA aliases (some Android WebViews still return the
    // deprecated names). Keep a single canonical zone so admin analytics don't
    // split the same population across duplicate rows.
    const TZ_ALIASES: Record<string, string> = {
      'Asia/Calcutta': 'Asia/Kolkata',
      'Asia/Katmandu': 'Asia/Kathmandu',
      'Asia/Rangoon': 'Asia/Yangon',
      'Asia/Saigon': 'Asia/Ho_Chi_Minh',
      'Europe/Kiev': 'Europe/Kyiv',
      'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
    };
    tz = TZ_ALIASES[tz] || tz;
    await update({ ...choice, notification_timezone: tz });
    // Everyone starts with the same virtual cash, kept in rupees and converted only for display.
    await (supabase as any).rpc('pt_ensure_balance', {});
  }, [userId, update]);

  return { ...state, loading: !!userId && !mine?.confirmed, refresh, update, completeRegionSelection };
}

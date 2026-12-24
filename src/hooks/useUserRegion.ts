import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { setActiveCurrency } from '@/lib/exchangeRate';
import { useTradingStore } from '@/stores/tradingStore';
import { saveIosPreferences, usesLocalIosPreferences } from '@/lib/iosPrivacy';
import { ensureIosRegionImported } from '@/lib/accountCurrency';

export type UserRegion = 'INDIA' | 'GLOBAL';
export type DisplayCurrency = 'INR' | 'USD';
export type NotificationMarket = 'IN_STOCKS' | 'US_STOCKS' | 'CRYPTO';

export interface UserRegionState {
  user_region: UserRegion;
  display_currency: DisplayCurrency;
  region_chosen_at: string | null;
  notification_markets: NotificationMarket[];
  notification_timezone: string;
}

const DEFAULT_STATE: UserRegionState = {
  user_region: 'INDIA',
  display_currency: 'INR',
  region_chosen_at: null,
  notification_markets: [],
  notification_timezone: 'Asia/Kolkata',
};

// Several parts of the app mount this hook together at start-up; they share one read.
let pendingProfile: { userId: string; read: Promise<{ data: any }> } | null = null;
function readRegionProfile(userId: string): Promise<{ data: any }> {
  if (pendingProfile?.userId === userId) return pendingProfile.read;
  const entry = {
    userId,
    read: Promise.resolve((supabase as any)
      .from('profiles')
      .select('user_region, display_currency, region_chosen_at, notification_markets, notification_timezone')
      .eq('id', userId)
      .maybeSingle()).finally(() => { if (pendingProfile === entry) pendingProfile = null; }) as Promise<{ data: any }>,
  };
  pendingProfile = entry;
  return entry.read;
}

export function useUserRegion() {
  const { user } = useAuth();
  const [state, setState] = useState<UserRegionState>(DEFAULT_STATE);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!user) { setLoading(false); return; }
    if (usesLocalIosPreferences()) {
      const local = await ensureIosRegionImported(user.id);
      const next: UserRegionState = {
        ...DEFAULT_STATE, ...local,
        display_currency: local.user_region === 'GLOBAL' ? 'USD' : 'INR',
        region_chosen_at: local.region_chosen_at || 'device-default',
      };
      setState(next);
      setActiveCurrency(next.display_currency);
      setLoading(false);
      return;
    }
    const { data } = await readRegionProfile(user.id);
    if (data) {
      const userRegion = (data.user_region as UserRegion) || 'INDIA';
      const displayCurrency: DisplayCurrency = userRegion === 'GLOBAL' ? 'USD' : 'INR';
      const next: UserRegionState = {
        user_region: userRegion,
        display_currency: displayCurrency,
        region_chosen_at: data.region_chosen_at ?? null,
        notification_markets: (data.notification_markets as NotificationMarket[]) || [],
        notification_timezone: data.notification_timezone || 'Asia/Kolkata',
      };
      setState(next);
      setActiveCurrency(next.display_currency);
      // M5 fix: GLOBAL users can hold both .NS and US tickers. Forcing
      // marketRegion='US' made inferYahooSymbol treat bare symbols (e.g.
      // "RELIANCE") as US tickers, causing Yahoo to return wrong prices and
      // the fill engine to wrongly USD→INR convert. Only force 'IN' for
      // regional India accounts; for GLOBAL, leave marketRegion at its current
      // value (defaults to 'IN') and let symbol suffix / explicit toggle drive
      // resolution.
      if (userRegion === 'INDIA') {
        useTradingStore.setState({ marketRegion: 'IN' });
      }
      if (data.display_currency !== displayCurrency) {
        (supabase as any).from('profiles').update({ display_currency: displayCurrency }).eq('id', user.id);
      }
    } else {
      setState(DEFAULT_STATE);
      setActiveCurrency('INR');
      useTradingStore.setState({ marketRegion: 'IN' });
    }
    setLoading(false);
  }, [user]);

  useEffect(() => {
    void refresh();
    window.addEventListener('ios-device-preferences-updated', refresh);
    return () => window.removeEventListener('ios-device-preferences-updated', refresh);
  }, [refresh]);

  const update = useCallback(async (patch: Partial<UserRegionState>) => {
    if (!user) return;
    const next = { ...state, ...patch };
    if (usesLocalIosPreferences()) {
      saveIosPreferences(user.id, { ...patch, region_chosen_at: patch.region_chosen_at || state.region_chosen_at || 'device-default' });
      setState(next);
      setActiveCurrency(next.user_region === 'GLOBAL' ? 'USD' : 'INR');
      return;
    }
    setState(next);
    if (patch.display_currency) setActiveCurrency(patch.display_currency);
    pendingProfile = null; // a read started before this change would bring the old choice back
    await (supabase as any).from('profiles').update(patch).eq('id', user.id);
  }, [user, state]);

  const completeRegionSelection = useCallback(async (
    region: UserRegion,
    markets: NotificationMarket[],
  ) => {
    if (!user) return;
    const display_currency: DisplayCurrency = region === 'GLOBAL' ? 'USD' : 'INR';
    if (usesLocalIosPreferences()) {
      await update({ user_region: region, display_currency, notification_markets: markets, region_chosen_at: new Date().toISOString() });
      return;
    }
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
    const patch = {
      user_region: region,
      display_currency,
      region_chosen_at: new Date().toISOString(),
      notification_markets: markets,
      notification_timezone: tz,
    };
    await (supabase as any).from('profiles').update(patch).eq('id', user.id);
    setActiveCurrency(display_currency);


    // Seed virtual balances. The app stores ALL balances in INR (the internal
    // unit) — format helpers convert to USD on display when the user is in
    // Global mode. So both India and Global users get ₹1 crore (10,000,000 INR)
    // which renders as ≈ $120,000 in USD display. This keeps a single source of
    // truth and avoids the double-conversion bug we hit when seeding in USD.
    await (supabase as any).rpc('pt_ensure_balance', {});
    setState((s) => ({ ...s, ...patch } as UserRegionState));
  }, [user, update]);

  const dismissLegacyInfo = useCallback(async () => {
    if (!user) return;
    if (usesLocalIosPreferences()) {
      await update({ region_chosen_at: 'device-default' });
      return;
    }
    const patch = {
      region_chosen_at: new Date().toISOString(),
      user_region: 'INDIA' as UserRegion,
      display_currency: 'INR' as DisplayCurrency,
    };
    await (supabase as any).from('profiles').update(patch).eq('id', user.id);
    setState((s) => ({ ...s, ...patch }));
    setActiveCurrency('INR');
  }, [user, update]);

  return { ...state, loading, refresh, update, completeRegionSelection, dismissLegacyInfo };
}

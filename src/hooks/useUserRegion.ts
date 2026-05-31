import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { setActiveCurrency } from '@/lib/exchangeRate';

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

export function useUserRegion() {
  const { user } = useAuth();
  const [state, setState] = useState<UserRegionState>(DEFAULT_STATE);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!user) { setLoading(false); return; }
    const { data } = await (supabase as any)
      .from('profiles')
      .select('user_region, display_currency, region_chosen_at, notification_markets, notification_timezone')
      .eq('id', user.id)
      .maybeSingle();
    if (data) {
      const next: UserRegionState = {
        user_region: (data.user_region as UserRegion) || 'INDIA',
        display_currency: (data.display_currency as DisplayCurrency) || 'INR',
        region_chosen_at: data.region_chosen_at ?? null,
        notification_markets: (data.notification_markets as NotificationMarket[]) || [],
        notification_timezone: data.notification_timezone || 'Asia/Kolkata',
      };
      setState(next);
      setActiveCurrency(next.display_currency);
    }
    setLoading(false);
  }, [user]);

  useEffect(() => { refresh(); }, [refresh]);

  const update = useCallback(async (patch: Partial<UserRegionState>) => {
    if (!user) return;
    const next = { ...state, ...patch };
    setState(next);
    if (patch.display_currency) setActiveCurrency(patch.display_currency);
    await (supabase as any).from('profiles').update(patch).eq('id', user.id);
  }, [user, state]);

  const completeRegionSelection = useCallback(async (
    region: UserRegion,
    markets: NotificationMarket[],
  ) => {
    if (!user) return;
    const display_currency: DisplayCurrency = region === 'GLOBAL' ? 'USD' : 'INR';
    const tz = region === 'GLOBAL' ? 'America/New_York' : 'Asia/Kolkata';
    const patch = {
      user_region: region,
      display_currency,
      region_chosen_at: new Date().toISOString(),
      notification_markets: markets,
      notification_timezone: tz,
    };
    await (supabase as any).from('profiles').update(patch).eq('id', user.id);
    setActiveCurrency(display_currency);


    // Seed virtual balances based on region. Only seed if there are no trades yet
    // (handle_new_user already created stock INR row; we overwrite for fresh accounts).
    if (region === 'GLOBAL') {
      // Set stock + crypto balances to USD 100k. Use upsert on (user_id, market).
      const rows = [
        { user_id: user.id, market: 'stock',  balance: 100000, initial_balance: 100000, currency: 'USD' },
        { user_id: user.id, market: 'crypto', balance: 100000, initial_balance: 100000, currency: 'USD' },
      ];
      await (supabase as any)
        .from('portfolio_balance')
        .upsert(rows, { onConflict: 'user_id,market' });
    } else {
      // Ensure crypto INR balance row exists (stock is created by trigger)
      await (supabase as any)
        .from('portfolio_balance')
        .upsert(
          [{ user_id: user.id, market: 'crypto', balance: 10000000, initial_balance: 10000000, currency: 'INR' }],
          { onConflict: 'user_id,market', ignoreDuplicates: true },
        );
    }
    setState((s) => ({ ...s, ...patch } as UserRegionState));
  }, [user]);

  const dismissLegacyInfo = useCallback(async () => {
    if (!user) return;
    const patch = {
      region_chosen_at: new Date().toISOString(),
      user_region: 'INDIA' as UserRegion,
      display_currency: 'INR' as DisplayCurrency,
    };
    await (supabase as any).from('profiles').update(patch).eq('id', user.id);
    setState((s) => ({ ...s, ...patch }));
  }, [user]);

  return { ...state, loading, refresh, update, completeRegionSelection, dismissLegacyInfo };
}

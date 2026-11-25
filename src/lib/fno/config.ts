import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAllFlags } from '@/lib/featureFlags';
import { activeInstruments, setFnoInstruments, type FnoInstrument, type FnoInstrumentSpecRow } from '../../../supabase/functions/_shared/options/instruments';
import { setIndianHolidays } from '../../../supabase/functions/_shared/tradingCalendar';
import { holidayRowsToMap, settingsFromFlags, type FnoSettings, type HolidayRow } from '../../../supabase/functions/_shared/options/settings';

/** Admin switches for F&O, live via the realtime feature-flag store. */
export function useFnoSettings(): FnoSettings {
  const flags = useAllFlags();
  return useMemo(() => settingsFromFlags(Object.values(flags).map(f => ({ key: f.key, enabled: f.enabled, value: f.value }))), [flags]);
}

let configVersion = 0;
const listeners = new Set<(v: number) => void>();

/**
 * Loads admin-managed lot sizes / strike steps and the holiday calendar and applies them
 * to the shared F&O modules (same functions the backend uses). Returns active instruments.
 */
export function useFnoRuntimeConfig(): { instruments: FnoInstrument[]; ready: boolean; version: number } {
  const [version, setVersion] = useState(configVersion);
  useEffect(() => { listeners.add(setVersion); return () => { listeners.delete(setVersion); }; }, []);
  const q = useQuery({
    queryKey: ['fno-runtime-config'],
    staleTime: 5 * 60_000,
    refetchInterval: 5 * 60_000,
    refetchIntervalInBackground: false,
    queryFn: async () => {
      const [specs, holidays] = await Promise.all([
        supabase.from('fno_instrument_specs').select('*'),
        supabase.from('trading_holidays').select('holiday_date,exchange,name,is_full_day').eq('exchange', 'NSE'),
      ]);
      if (!specs.error) setFnoInstruments(specs.data as unknown as FnoInstrumentSpecRow[]);
      if (!holidays.error) setIndianHolidays(holidayRowsToMap(holidays.data as HolidayRow[]));
      configVersion += 1;
      listeners.forEach(l => l(configVersion));
      return configVersion;
    },
  });
  return { instruments: activeInstruments(), ready: q.isFetched, version };
}

/** Instrument picker options shared by live F&O and replay (indices first, then stocks, then MCX commodities). */
export function fnoInstrumentOptions(instruments: FnoInstrument[]) {
  const order: Record<string, number> = { index: 0, stock: 1, commodity: 2 };
  return [...instruments].sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9)).map(i => ({
    value: i.symbol, label: i.symbol, sublabel: i.name,
    group: i.kind === 'index' ? 'Indices' : i.kind === 'commodity' ? 'MCX Commodities' : 'Stocks',
  }));
}

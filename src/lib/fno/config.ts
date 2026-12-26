import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { readDevice, writeDevice } from '@/lib/deviceCache';
import { FNO_ON_SEPARATE_PROJECT } from '@/integrations/supabase/fnoClient';
import { useAllFlags } from '@/lib/featureFlags';
import { activeInstruments, setFnoInstruments, type FnoInstrument, type FnoInstrumentSpecRow } from '../../../supabase/functions/_shared/options/instruments';
import { setIndianHolidays, setSpecialSessions, type SpecialSession } from '../../../supabase/functions/_shared/tradingCalendar';
import { DEFAULT_FNO_SETTINGS, holidayRowsToMap, settingsFromFlags, type FnoSettings, type HolidayRow } from '../../../supabase/functions/_shared/options/settings';

// When F&O is deployed to the user's OWN Supabase (VITE_FNO_SUPABASE_URL),
// Lovable's feature_flags table no longer owns F&O cadence — it would be
// authoritative for a DB on a different project than the one serving F&O,
// which is exactly the leak we want to close. These keys come from the F&O
// code defaults instead; the rest (fno_enabled, kill switches, etc.) are
// still honored from Lovable since that's where entitlement state lives.
const FNO_SPLIT_IGNORED_FLAGS = new Set<string>([
  'fno_chain_poll_seconds',
  'free_chain_poll_seconds',
  'pro_chain_poll_seconds',
  'fno_degraded_poll_seconds',
  // margin lives in the F&O backend's own settings when F&O is split; a
  // stale Lovable admin flag used to clamp the client to 12% and the
  // margin display diverged from ZeroStake (which prices at ~11.36% SPAN).
  'fno_margin_pct',
]);

/** Admin switches for F&O, live via the realtime feature-flag store. */
export function useFnoSettings(): FnoSettings {
  const flags = useAllFlags();
  return useMemo(() => {
    const rows = Object.values(flags)
      .filter(f => !(FNO_ON_SEPARATE_PROJECT && FNO_SPLIT_IGNORED_FLAGS.has(f.key)))
      .map(f => ({ key: f.key, enabled: f.enabled, value: f.value }));
    const merged = settingsFromFlags(rows);
    // Belt-and-braces: even when the flag is forwarded from Lovable, never let
    // a value above DEFAULT_FNO_SETTINGS stick for pro cadence if F&O is on
    // our own backend — the user pays for a faster tier and shouldn't lose it
    // to a stale admin seed.
    if (FNO_ON_SEPARATE_PROJECT) {
      return {
        ...merged,
        pollSeconds: DEFAULT_FNO_SETTINGS.pollSeconds,
        freePollSeconds: DEFAULT_FNO_SETTINGS.freePollSeconds,
        proPollSeconds: DEFAULT_FNO_SETTINGS.proPollSeconds,
        degradedPollSeconds: DEFAULT_FNO_SETTINGS.degradedPollSeconds,
        marginPct: DEFAULT_FNO_SETTINGS.marginPct,
      };
    }
    return merged;
  }, [flags]);
}

async function loadTradingHolidays(): Promise<boolean> {
  const [{ data, error }, special] = await Promise.all([
    supabase.from('trading_holidays').select('holiday_date,exchange,name,is_full_day').eq('exchange', 'NSE'),
    // The generated types are older than this table; a backend without it keeps the built-in days.
    supabase.from('special_sessions' as never).select('segment,session_date,opens,closes,name'),
  ]);
  if (!error) {
    setIndianHolidays(holidayRowsToMap(data as HolidayRow[]));
    writeDevice(HOLIDAYS_KEY, data);
  }
  if (!special.error && special.data) {
    setSpecialSessions(special.data as unknown as SpecialSession[]);
    writeDevice(SPECIAL_KEY, special.data);
  }
  return !error;
}

// Start with the lot sizes, strikes and holidays last seen on this device. The built-in list can be
// older than the exchange's, and showed a wrong lot size until the server had answered.
const SPECS_KEY = 'algoinsight:fno-specs:v1';
const HOLIDAYS_KEY = 'algoinsight:holidays:v1';
const savedSpecs = readDevice<FnoInstrumentSpecRow[]>(SPECS_KEY);
if (Array.isArray(savedSpecs) && savedSpecs.length) setFnoInstruments(savedSpecs);
const savedHolidays = readDevice<HolidayRow[]>(HOLIDAYS_KEY);
if (Array.isArray(savedHolidays) && savedHolidays.length) setIndianHolidays(holidayRowsToMap(savedHolidays));
const SPECIAL_KEY = 'algoinsight:special-sessions:v1';
const savedSpecial = readDevice<SpecialSession[]>(SPECIAL_KEY);
if (Array.isArray(savedSpecial)) setSpecialSessions(savedSpecial);

/** Applies the admin-managed Indian holidays app-wide. True once tried; the built-in list stays when it fails. */
export function useTradingHolidays(): boolean {
  return useQuery({ queryKey: ['trading-holidays'], staleTime: 60 * 60_000, retry: 1, queryFn: loadTradingHolidays }).isFetched;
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
      const [specs] = await Promise.all([
        supabase.from('fno_instrument_specs').select('*'),
        loadTradingHolidays(),
      ]);
      if (!specs.error) {
        setFnoInstruments(specs.data as unknown as FnoInstrumentSpecRow[]);
        writeDevice(SPECS_KEY, specs.data);
      }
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

/** Replay-only underlyings. Matches ZeroStake (NIFTY50 / BANKNIFTY / SENSEX)
 *  because: (a) these are the only symbols with reliably backfilled minute
 *  history for the preset replay windows, and (b) model option prices for
 *  single-stock F&O diverge further from the real LTP tape, which makes
 *  replay P&L misleading. Expand only when we have verified per-contract
 *  historical quotes for each addition. */
const REPLAY_WHITELIST = new Set(['NIFTY', 'BANKNIFTY', 'SENSEX']);

export function replayInstrumentOptions(instruments: FnoInstrument[]) {
  return fnoInstrumentOptions(instruments.filter((i) => REPLAY_WHITELIST.has(i.symbol)));
}

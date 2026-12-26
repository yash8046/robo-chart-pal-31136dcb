// Loads admin-managed F&O config (flags, contract specs, holidays) for functions,
// cached briefly per instance. A failed load keeps the last good values, or the
// built-in defaults on a cold instance, so outages never stop settlement.
import { applySpecialSessions, HOLIDAY_COLUMNS, SPECIAL_COLUMNS } from '../market/calendar.ts';
import { setIndianHolidays } from '../tradingCalendar.ts';
import { setFnoInstruments, type FnoInstrumentSpecRow } from './instruments.ts';
import { DEFAULT_FNO_SETTINGS, FNO_FLAG_KEYS, holidayRowsToMap, settingsFromFlags, type FnoSettings, type HolidayRow } from './settings.ts';

const TTL_MS = 60_000;
let cached: { at: number; settings: FnoSettings } | null = null;
let inflight: Promise<FnoSettings> | null = null;

// deno-lint-ignore no-explicit-any
export async function loadFnoRuntime(admin: any, requireFresh = false): Promise<FnoSettings> {
  if (!requireFresh && cached && Date.now() - cached.at < TTL_MS) return cached.settings;
  if (inflight) return inflight;
  inflight = (async () => {
    const [flags, specs, holidays, special] = await Promise.all([
      admin.from('feature_flags').select('key,enabled,value').in('key', FNO_FLAG_KEYS as unknown as string[]),
      admin.from('fno_instrument_specs').select('*'),
      admin.from('trading_holidays').select(HOLIDAY_COLUMNS).eq('exchange', 'NSE'),
      admin.from('special_sessions').select(SPECIAL_COLUMNS),
    ]);
    if (requireFresh && (flags.error || specs.error || holidays.error)) throw new Error('F&O controls unavailable; automated fills deferred.');
    const settings = flags.error ? (cached?.settings ?? DEFAULT_FNO_SETTINGS) : settingsFromFlags(flags.data);
    if (!specs.error) setFnoInstruments(specs.data as FnoInstrumentSpecRow[]);
    if (!holidays.error) setIndianHolidays(holidayRowsToMap(holidays.data as HolidayRow[]));
    applySpecialSessions(special);
    if (flags.error || specs.error || holidays.error) console.warn('fno runtime config partially unavailable', flags.error?.message, specs.error?.message, holidays.error?.message);
    cached = { at: Date.now(), settings };
    return settings;
  })().finally(() => { inflight = null; });
  return inflight;
}

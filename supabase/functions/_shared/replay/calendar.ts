// Pure helpers for the historical replay pipeline: which past sessions can be ingested,
// at what resolution, and how raw provider candles become validated completed bars.
import { isTradingDay, getHolidayName } from '../tradingCalendar.ts';
import { istDate } from '../options/instruments.ts';
import type { ReplayBar } from './types.ts';

const DAY_MS = 86_400_000;
const SESSION_OPEN_MIN = 9 * 60 + 15;
const SESSION_CLOSE_MIN = 15 * 60 + 30;
/**
 * Provider intraday retention. Updated when the primary source became the upstream
 * charting_service (same endpoint the ZeroStake APK uses), which serves ~30
 * days of 1-minute bars and ~1 year of 5-minute bars — the Yahoo-era 57-day
 * cap was cutting off anything before early October.
 */
export const ONE_MINUTE_MAX_AGE_DAYS = 28;
export const FIVE_MINUTE_MAX_AGE_DAYS = 365;
const MIN_COVERAGE = 0.8;

const istMinute = (seconds: number) => Math.floor(((seconds * 1000 + 19_800_000) % DAY_MS) / 60_000);
const hhmm = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

/** Finest interval still retrievable for that session, or null once it has aged out. */
export function replayIntervalFor(date: string, nowMs: number): 60 | 300 | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(`${date}T15:30:00+05:30`))) return null;
  const age = (nowMs - Date.parse(`${date}T15:30:00+05:30`)) / DAY_MS;
  if (age < 0) return null;
  if (age <= ONE_MINUTE_MAX_AGE_DAYS) return 60;
  if (age <= FIVE_MINUTE_MAX_AGE_DAYS) return 300;
  return null;
}

export type ReplayDateState = 'session' | 'weekend' | 'holiday' | 'no_local_data' | 'load_failed';
/** Calendar eligibility is independent of the provider's archival retention. */
export function completedReplayDate(date: string, nowMs: number, stored = false): boolean {
  const close = Date.parse(`${date}T15:45:00+05:30`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(close) || nowMs < close) return false;
  return stored || replayDateState(date, false) === 'no_local_data';
}
/** A verified stored session wins over weekend heuristics (special exchange sessions). */
export function replayDateState(date: string, stored: boolean, failed = false): ReplayDateState {
  if (failed) return 'load_failed';
  if (stored) return 'session';
  const time = Date.parse(`${date}T12:00:00+05:30`);
  if (!Number.isFinite(time)) return 'no_local_data';
  if (getHolidayName(time, 'IN')) return 'holiday';
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', weekday: 'short' }).format(time);
  if (weekday === 'Sat' || weekday === 'Sun') return 'weekend';
  return 'no_local_data';
}

/** Completed Indian trading sessions still fetchable from the provider, newest first. */
export function candidateReplayDates(nowMs: number, maxAgeDays = FIVE_MINUTE_MAX_AGE_DAYS): string[] {
  const out: string[] = [];
  const today = istDate(nowMs);
  for (let back = 0; back <= maxAgeDays + 1; back++) {
    const date = istDate(Date.parse(`${today}T12:00:00+05:30`) - back * DAY_MS);
    // Today only after the close has settled.
    if (date === today && nowMs < Date.parse(`${date}T15:45:00+05:30`)) continue;
    if (!isTradingDay(Date.parse(`${date}T12:00:00+05:30`), 'IN')) continue;
    if (replayIntervalFor(date, nowMs) === null) continue;
    out.push(date);
  }
  return out;
}

export interface RawCandles {
  timestamps: number[];
  open: (number | null)[]; high: (number | null)[]; low: (number | null)[]; close: (number | null)[]; volume: (number | null)[];
}

/**
 * Converts provider candles (stamped at bar start) into completed bars stamped at completion,
 * inside the 09:15–15:30 IST session of `date`. Inconsistent or empty candles are dropped and
 * reported as missing intervals; nothing is interpolated or invented.
 */
export function normalizeSessionBars(raw: RawCandles, date: string, intervalSeconds: number): { bars: ReplayBar[]; missingIntervals: string[] } {
  const bars: ReplayBar[] = [];
  const seen = new Set<number>();
  raw.timestamps.forEach((start, i) => {
    const [open, high, low, close] = [raw.open[i], raw.high[i], raw.low[i], raw.close[i]];
    if (![open, high, low, close].every(v => typeof v === 'number' && Number.isFinite(v) && v > 0)) return;
    const o = open as number, h = high as number, l = low as number, c = close as number;
    if (h < Math.max(o, c) || l > Math.min(o, c)) return;
    if (start % intervalSeconds !== 0 && (start + 19_800) % intervalSeconds !== 0) return;
    const time = start + intervalSeconds;
    if (istDate(start * 1000) !== date || istMinute(start) < SESSION_OPEN_MIN || istMinute(time) > SESSION_CLOSE_MIN || istMinute(time) === 0) return;
    if (seen.has(time)) return;
    seen.add(time);
    const volume = raw.volume[i];
    bars.push({ time, open: o, high: h, low: l, close: c, ...(typeof volume === 'number' && volume > 0 ? { volume } : {}) });
  });
  bars.sort((a, b) => a.time - b.time);
  const step = intervalSeconds / 60;
  const expected = (SESSION_CLOSE_MIN - SESSION_OPEN_MIN) / step;
  const present = new Set(bars.map(b => istMinute(b.time) - step));
  const missingIntervals: string[] = [];
  for (let m = SESSION_OPEN_MIN; m < SESSION_CLOSE_MIN; m += step) if (!present.has(m)) missingIntervals.push(hhmm(m));
  if (bars.length < expected * MIN_COVERAGE) throw new Error(`Only ${bars.length} of ${expected} candles are available for ${date}.`);
  return { bars, missingIntervals: missingIntervals.slice(0, 50) };
}

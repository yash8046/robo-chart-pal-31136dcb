// F&O instrument specification and expiry calendar.
// Lot sizes / steps follow the exchange revision effective Jan 2026 — verify against
// the latest NSE/BSE circular before each release (exchanges revise them periodically).
import { isTradingDay } from '../tradingCalendar.ts';

export type InstrumentKind = 'index' | 'stock';
export type ExpiryRule = { weekday: 2 | 4; weekly: boolean };

export interface FnoInstrument {
  symbol: string;
  name: string;
  kind: InstrumentKind;
  underlyingYahoo: string;
  lotSize: number;
  tickSize: number;
  strikeStep: number;
  exchange: 'NSE' | 'BSE';
  expiry: ExpiryRule;
  /** Model IV multiplier applied to India VIX (or fallback IV) for this underlying. */
  ivFactor: number;
  fallbackIv: number;
}

export const FNO_INSTRUMENTS: readonly FnoInstrument[] = [
  { symbol: 'NIFTY', name: 'Nifty 50', kind: 'index', underlyingYahoo: '^NSEI', lotSize: 65, tickSize: 0.05, strikeStep: 50, exchange: 'NSE', expiry: { weekday: 2, weekly: true }, ivFactor: 1, fallbackIv: 0.14 },
  { symbol: 'BANKNIFTY', name: 'Nifty Bank', kind: 'index', underlyingYahoo: '^NSEBANK', lotSize: 30, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 2, weekly: false }, ivFactor: 1.15, fallbackIv: 0.16 },
  { symbol: 'FINNIFTY', name: 'Nifty Financial Services', kind: 'index', underlyingYahoo: 'NIFTY_FIN_SERVICE.NS', lotSize: 60, tickSize: 0.05, strikeStep: 50, exchange: 'NSE', expiry: { weekday: 2, weekly: false }, ivFactor: 1.05, fallbackIv: 0.15 },
  { symbol: 'MIDCPNIFTY', name: 'Nifty Midcap Select', kind: 'index', underlyingYahoo: 'NIFTY_MID_SELECT.NS', lotSize: 120, tickSize: 0.05, strikeStep: 25, exchange: 'NSE', expiry: { weekday: 2, weekly: false }, ivFactor: 1.25, fallbackIv: 0.18 },
  { symbol: 'SENSEX', name: 'BSE Sensex', kind: 'index', underlyingYahoo: '^BSESN', lotSize: 20, tickSize: 0.05, strikeStep: 100, exchange: 'BSE', expiry: { weekday: 4, weekly: true }, ivFactor: 1, fallbackIv: 0.14 },
];

export function findInstrument(symbol: string): FnoInstrument | undefined {
  return FNO_INSTRUMENTS.find(item => item.symbol === symbol);
}

const IST_OFFSET_MS = 5.5 * 3600 * 1000;
const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** Expiry instant: 15:30 IST on the expiry date (YYYY-MM-DD). */
export function expiryMs(expiry: string): number {
  return Date.parse(`${expiry}T15:30:00+05:30`);
}

/** Today's IST calendar date. */
export function istDate(nowMs: number): string {
  return ymd(new Date(nowMs + IST_OFFSET_MS));
}

function isExchangeDay(date: Date): boolean {
  // Noon IST on that calendar date.
  return isTradingDay(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 6, 30), 'IN');
}

/** Moves a holiday expiry to the previous trading day (exchange practice). */
function adjustForHoliday(date: Date): Date {
  const d = new Date(date);
  for (let i = 0; i < 10 && !isExchangeDay(d); i++) d.setUTCDate(d.getUTCDate() - 1);
  return d;
}

function lastWeekdayOfMonth(year: number, month0: number, weekday: number): Date {
  const d = new Date(Date.UTC(year, month0 + 1, 0));
  while (d.getUTCDay() !== weekday) d.setUTCDate(d.getUTCDate() - 1);
  return d;
}

/**
 * Weekly (when the segment lists weeklies) + next three monthly expiries,
 * holiday-adjusted, excluding any whose 15:30 IST close has passed.
 */
export function listExpiries(inst: FnoInstrument, nowMs: number, weeklyCount = 4): string[] {
  const out = new Set<string>();
  const today = new Date(Date.parse(`${istDate(nowMs)}T00:00:00Z`));
  const live = (d: Date) => expiryMs(ymd(d)) > nowMs;
  if (inst.expiry.weekly) {
    const d = new Date(today);
    while (d.getUTCDay() !== inst.expiry.weekday) d.setUTCDate(d.getUTCDate() + 1);
    for (let guard = 0; out.size < weeklyCount && guard < 20; guard++) {
      const adj = adjustForHoliday(d);
      if (live(adj)) out.add(ymd(adj));
      d.setUTCDate(d.getUTCDate() + 7);
    }
  }
  let months = 0;
  for (let m = 0; months < 3 && m < 6; m++) {
    const adj = adjustForHoliday(lastWeekdayOfMonth(today.getUTCFullYear(), today.getUTCMonth() + m, inst.expiry.weekday));
    if (live(adj)) { out.add(ymd(adj)); months++; }
  }
  return [...out].sort();
}

/** True if `expiry` is the monthly (last-week) contract for its month. */
export function isMonthlyExpiry(inst: FnoInstrument, expiry: string): boolean {
  const d = new Date(`${expiry}T00:00:00Z`);
  return ymd(adjustForHoliday(lastWeekdayOfMonth(d.getUTCFullYear(), d.getUTCMonth(), inst.expiry.weekday))) === expiry;
}

/** NSE/BSE derivatives session: trading day, 09:15–15:30 IST. */
export function isFnoMarketOpen(nowMs: number): boolean {
  if (!isTradingDay(nowMs, 'IN')) return false;
  const ist = new Date(nowMs + IST_OFFSET_MS);
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return minutes >= 9 * 60 + 15 && minutes < 15 * 60 + 30;
}

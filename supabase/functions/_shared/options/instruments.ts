// F&O instrument specification and expiry calendar.
// Lot sizes / steps follow the exchange revision effective Jan 2026 — verify against
// the latest NSE/BSE circular before each release (exchanges revise them periodically).
import { isTradingDay } from '../tradingCalendar.ts';

export type InstrumentKind = 'index' | 'stock' | 'commodity';
export type ExpiryRule = { weekday: 1 | 2 | 3 | 4 | 5; weekly: boolean };

export interface FnoInstrument {
  symbol: string;
  name: string;
  kind: InstrumentKind;
  underlyingYahoo: string;
  lotSize: number;
  tickSize: number;
  strikeStep: number;
  exchange: 'NSE' | 'BSE' | 'MCX';
  expiry: ExpiryRule;
  /** Model IV multiplier applied to India VIX (or fallback IV) for this underlying. */
  ivFactor: number;
  fallbackIv: number;
  contractMonths?: Record<string, { lot_size: number; strike_step: number; strike_steps?: number[] }>;
  reviewDue?: string;
}

/** Built-in defaults; public.fno_instrument_specs overrides them at runtime (setFnoInstruments). */
export const FNO_INSTRUMENTS: readonly FnoInstrument[] = [
  { symbol: 'NIFTY', name: 'Nifty 50', kind: 'index', underlyingYahoo: '^NSEI', lotSize: 65, tickSize: 0.05, strikeStep: 50, exchange: 'NSE', expiry: { weekday: 2, weekly: true }, ivFactor: 1, fallbackIv: 0.14 },
  { symbol: 'BANKNIFTY', name: 'Nifty Bank', kind: 'index', underlyingYahoo: '^NSEBANK', lotSize: 30, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 2, weekly: false }, ivFactor: 1.15, fallbackIv: 0.16 },
  { symbol: 'FINNIFTY', name: 'Nifty Financial Services', kind: 'index', underlyingYahoo: 'NIFTY_FIN_SERVICE.NS', lotSize: 60, tickSize: 0.05, strikeStep: 50, exchange: 'NSE', expiry: { weekday: 2, weekly: false }, ivFactor: 1.05, fallbackIv: 0.15 },
  { symbol: 'MIDCPNIFTY', name: 'Nifty Midcap Select', kind: 'index', underlyingYahoo: 'NIFTY_MID_SELECT.NS', lotSize: 120, tickSize: 0.05, strikeStep: 25, exchange: 'NSE', expiry: { weekday: 2, weekly: false }, ivFactor: 1.25, fallbackIv: 0.18 },
  { symbol: 'SENSEX', name: 'BSE Sensex', kind: 'index', underlyingYahoo: '^BSESN', lotSize: 20, tickSize: 0.05, strikeStep: 100, exchange: 'BSE', expiry: { weekday: 4, weekly: true }, ivFactor: 1, fallbackIv: 0.14 },
  // MCX commodity options — monthly expiries (last Thursday of contract month). Lot sizes/IV are
  // the standard MCX specs effective 2026; admin can override via fno_instrument_specs.
  // MCX commodity strike steps verified live against Groww's option_chain endpoint
  // (2026-11 session). Previous values (GOLD 100, SILVER 250, COPPER 5) didn't
  // match the exchange's actual grid, so the terminal's ATM pick + strike picker
  // produced strikes with no data (every other row was empty) and the Black-
  // Scholes model fallback misaligned with the chain.
  { symbol: 'GOLD', name: 'Gold (MCX)', kind: 'commodity', underlyingYahoo: 'GC=F', lotSize: 100, tickSize: 1, strikeStep: 500, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.14 },
  { symbol: 'SILVER', name: 'Silver (MCX)', kind: 'commodity', underlyingYahoo: 'SI=F', lotSize: 30, tickSize: 1, strikeStep: 1000, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.22 },
  { symbol: 'CRUDEOIL', name: 'Crude Oil (MCX)', kind: 'commodity', underlyingYahoo: 'CL=F', lotSize: 100, tickSize: 1, strikeStep: 50, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'NATURALGAS', name: 'Natural Gas (MCX)', kind: 'commodity', underlyingYahoo: 'NG=F', lotSize: 1250, tickSize: 0.1, strikeStep: 5, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.40 },
  { symbol: 'COPPER', name: 'Copper (MCX)', kind: 'commodity', underlyingYahoo: 'HG=F', lotSize: 2500, tickSize: 0.05, strikeStep: 10, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.22 },
];

export interface FnoInstrumentSpecRow {
  symbol: string; name: string; kind: string; exchange: string; underlying_yahoo: string;
  lot_size: number; strike_step: number | string; tick_size: number | string; expiry_weekday: number;
  weekly_expiry: boolean; iv_factor: number | string; fallback_iv: number | string; is_active: boolean; sort_order?: number;
  contract_months?: unknown; review_due?: string | null;
}

let registry: FnoInstrument[] = [...FNO_INSTRUMENTS];
let inactive = new Set<string>();

/** Maps admin spec rows onto instruments; invalid rows are skipped. */
export function specRowsToInstruments(rows: FnoInstrumentSpecRow[]): { instruments: FnoInstrument[]; inactive: string[] } {
  const instruments: FnoInstrument[] = [];
  const off: string[] = [];
  for (const r of [...rows].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))) {
    const lot = Number(r.lot_size), step = Number(r.strike_step), tick = Number(r.tick_size), wd = Number(r.expiry_weekday);
    if (!r.symbol || !(lot > 0) || !(step > 0) || !(tick > 0) || !(wd >= 1 && wd <= 5)) continue;
    const kind: InstrumentKind = r.kind === 'commodity' ? 'commodity' : r.kind === 'stock' ? 'stock' : 'index';
    const exchange: FnoInstrument['exchange'] = r.exchange === 'MCX' ? 'MCX' : r.exchange === 'BSE' ? 'BSE' : 'NSE';
    instruments.push({
      symbol: r.symbol, name: r.name, kind, underlyingYahoo: r.underlying_yahoo,
      lotSize: lot, tickSize: tick, strikeStep: step, exchange,
      expiry: { weekday: wd as ExpiryRule['weekday'], weekly: !!r.weekly_expiry },
      ivFactor: Number(r.iv_factor) > 0 ? Number(r.iv_factor) : 1, fallbackIv: Number(r.fallback_iv) > 0 ? Number(r.fallback_iv) : 0.15,
      contractMonths: parseContractMonths(r.contract_months), reviewDue: r.review_due ?? undefined,
    });
    if (!r.is_active) off.push(r.symbol);
  }
  return { instruments, inactive: off };
}

/** Applies the admin-managed instrument list; an empty list keeps the built-in defaults. */
export function setFnoInstruments(rows: FnoInstrumentSpecRow[] | null): void {
  const mapped = rows ? specRowsToInstruments(rows) : { instruments: [], inactive: [] };
  // Merge: DB rows win per symbol, built-ins fill in whatever the DB omits.
  // Lovable's fno_instrument_specs only has indices + stocks (no MCX rows), so
  // replacing wholesale dropped GOLD/SILVER/CRUDEOIL/NATURALGAS/COPPER and broke
  // the /mcx page and the commodity entries in the F&O picker.
  const bySymbol = new Map<string, FnoInstrument>();
  for (const b of FNO_INSTRUMENTS) bySymbol.set(b.symbol, b);
  for (const d of mapped.instruments) bySymbol.set(d.symbol, d);
  registry = [...bySymbol.values()];
  inactive = new Set(mapped.inactive);
}

/** Every known instrument (including inactive ones, so open positions keep their spec). */
export function allInstruments(): readonly FnoInstrument[] { return registry; }
/** Instruments open for new practice orders. */
export function activeInstruments(): FnoInstrument[] { return registry.filter(i => !inactive.has(i.symbol)); }
export function isInstrumentActive(symbol: string): boolean { return !inactive.has(symbol) && registry.some(i => i.symbol === symbol); }

export function findInstrument(symbol: string): FnoInstrument | undefined {
  return registry.find(item => item.symbol === symbol);
}

export function parseContractMonths(value: unknown): NonNullable<FnoInstrument['contractMonths']> {
  const out: NonNullable<FnoInstrument['contractMonths']> = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [month, raw] of Object.entries(value)) {
    if (!/^\d{4}-\d{2}$/.test(month) || !raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const lot = Number(entry.lot_size), step = Number(entry.strike_step);
    if (Number.isInteger(lot) && lot > 0 && Number.isFinite(step) && step > 0) out[month] = { lot_size: lot, strike_step: step, strike_steps: Array.isArray(entry.strike_steps) ? entry.strike_steps.filter((v): v is number => typeof v === 'number' && v > 0) : undefined };
  }
  return out;
}

/** Snapshot the selected expiry's metadata; existing ledgers retain their own lots. */
export function instrumentForExpiry(inst: FnoInstrument, expiry: string): FnoInstrument {
  const month = inst.contractMonths?.[expiry.slice(0, 7)];
  if (inst.kind === 'stock' && !month) throw new Error('Stock contract metadata needs review for this expiry.');
  return month ? { ...inst, lotSize: month.lot_size, strikeStep: month.strike_step } : inst;
}

/** MCX commodity session: trading day, 09:00–23:30 IST. */
export function isMcxMarketOpen(nowMs: number): boolean {
  if (!isTradingDay(nowMs, 'IN')) return false;
  const ist = new Date(nowMs + IST_OFFSET_MS);
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return minutes >= 9 * 60 && minutes < 23 * 60 + 30;
}

/** Market-open check for the instrument's exchange (MCX has longer hours than NSE/BSE). */
export function isMarketOpenFor(inst: FnoInstrument, nowMs: number): boolean {
  return inst.exchange === 'MCX' ? isMcxMarketOpen(nowMs) : isFnoMarketOpen(nowMs);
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
  return [...out].sort().filter(date => inst.kind !== 'stock' || !!inst.contractMonths?.[date.slice(0, 7)]);
}

/** True if `expiry` is the monthly (last-week) contract for its month. */
export function isMonthlyExpiry(inst: FnoInstrument, expiry: string): boolean {
  const d = new Date(`${expiry}T00:00:00Z`);
  return ymd(adjustForHoliday(lastWeekdayOfMonth(d.getUTCFullYear(), d.getUTCMonth(), inst.expiry.weekday))) === expiry;
}

/** Error message when an expiry is not tradable for the instrument, else null. */
export function validateFnoExpiry(inst: FnoInstrument, expiry: string, expiries: string[], futuresExpiries: string[]): string | null {
  if (!expiries.includes(expiry) && !futuresExpiries.includes(expiry)) return 'Expiry is not open for trading.';
  return null;
}

/** NSE/BSE derivatives session: trading day, 09:15–15:30 IST. */
export function isFnoMarketOpen(nowMs: number): boolean {
  if (!isTradingDay(nowMs, 'IN')) return false;
  const ist = new Date(nowMs + IST_OFFSET_MS);
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return minutes >= 9 * 60 + 15 && minutes < 15 * 60 + 30;
}

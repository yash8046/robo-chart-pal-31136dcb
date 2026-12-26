// Timezone- and DST-aware market hours utility.
// Used by the Settings UI to render market sessions in the user's local TZ,
// and (mirrored in the edge function) by the notification cron.

import { stockMiddayMinute } from '../../supabase/functions/_shared/notifications/timing';
import { istDate, sessionCloseMs, sessionOpenMs } from '../../supabase/functions/_shared/options/instruments';

export type MarketId = 'IN' | 'FNO' | 'MCX' | 'US' | 'CRYPTO';

export const MARKET_SESSIONS: Record<
  'IN' | 'US',
  { openH: number; openM: number; closeH: number; closeM: number; zone: string; label: string; emoji: string }
> = {
  IN: { openH: 9, openM: 15, closeH: 15, closeM: 30, zone: 'Asia/Kolkata', label: 'Indian Stocks (NSE/BSE)', emoji: '🇮🇳' },
  US: { openH: 9, openM: 30, closeH: 16, closeM: 0,  zone: 'America/New_York', label: 'US Stocks', emoji: '🇺🇸' },
};

export const MARKET_LABELS: Record<MarketId, { label: string; emoji: string }> = {
  IN: { label: 'Indian Stocks (NSE/BSE)', emoji: '🇮🇳' },
  FNO: { label: 'F&O (NSE/BSE)', emoji: '📈' },
  MCX: { label: 'Commodities (MCX)', emoji: '🪙' },
  US: { label: 'US Stocks', emoji: '🇺🇸' },
  CRYPTO: { label: 'Crypto (24/7)', emoji: '₿' },
};

export function detectUserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  } catch {
    return 'Asia/Kolkata';
  }
}

/**
 * Given a market & date, return UTC ms for that market's open and close on
 * the market-local calendar date that "contains" the given UTC timestamp.
 * DST-safe via Intl.
 */
function marketDateOnUtc(refUtcMs: number, marketZone: string, hour: number, minute: number): number {
  // Compute the YYYY-MM-DD in the market zone, then resolve "that date at hh:mm market-local time" → UTC.
  const ymd = new Intl.DateTimeFormat('en-CA', {
    timeZone: marketZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(refUtcMs));
  const [Y, M, D] = ymd.split('-').map(Number);
  // Probe noon UTC of that date and read back the local hour to discover offset.
  const probe = Date.UTC(Y, M - 1, D, 12);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: marketZone, hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date(probe));
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value || '0');
  const localHour = get('hour') % 24;
  const localMin = get('minute');
  // offset = local - utc (in minutes)
  let offsetMin = (localHour - 12) * 60 + localMin;
  if (offsetMin > 14 * 60) offsetMin -= 24 * 60;
  if (offsetMin < -14 * 60) offsetMin += 24 * 60;
  // target = local target in UTC: Date.UTC(Y,M-1,D,hour,minute) - offsetMin
  return Date.UTC(Y, M - 1, D, hour, minute) - offsetMin * 60_000;
}

export function getMarketOpenCloseUtc(market: 'IN' | 'US', refUtcMs = Date.now()): { open: number; close: number } {
  const s = MARKET_SESSIONS[market];
  return {
    open: marketDateOnUtc(refUtcMs, s.zone, s.openH, s.openM),
    close: marketDateOnUtc(refUtcMs, s.zone, s.closeH, s.closeM),
  };
}

function fmtTime(utcMs: number, userTz: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: userTz, hour: 'numeric', minute: '2-digit', hour12: true,
  }).format(new Date(utcMs));
}

function dayOffsetLabel(utcMs: number, userTz: string, refUtcMs: number): string {
  const ymd = (ms: number) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: userTz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  const a = ymd(refUtcMs);
  const b = ymd(utcMs);
  if (a === b) return '';
  // Compare as date strings
  return b < a ? ' (prev day)' : ' (next day)';
}

export interface ScheduledSlot {
  id: string;
  label: string;
  /** UTC ms for today */
  utcMs: number;
  /** Display string in user's TZ, e.g. "7:00 PM (next day)" */
  localTime: string;
}

/**
 * 8 standard notification slots for a stock market, expressed in the user's TZ.
 */
export function getStockMarketSlots(market: 'IN' | 'US', userTz: string, refUtcMs = Date.now()): ScheduledSlot[] {
  const { open, close } = getMarketOpenCloseUtc(market, refUtcMs);
  const session = MARKET_SESSIONS[market];
  const minute = stockMiddayMinute(market, session.openH * 60 + session.openM, session.closeH * 60 + session.closeM);
  const midday = marketDateOnUtc(refUtcMs, session.zone, Math.floor(minute / 60), minute % 60);
  const slots: Array<[string, string, number]> = [
    ['pre_open_15',   '15 min before open',     open - 15 * 60_000],
    ['open',          'At market open',         open],
    ['post_open_30',  '30 min after open',      open + 30 * 60_000],
    ['hourly',        'Every hour during session', open + 60 * 60_000],
    ['midday',        'Midday summary',         midday],
    ['pre_close_60',  '1 hour before close',    close - 60 * 60_000],
    ['close',         'At market close',        close],
    ['eod_summary',   'End-of-day summary',     close + 30 * 60_000],
  ];
  return slots.map(([id, label, utcMs]) => ({
    id, label, utcMs,
    localTime: fmtTime(utcMs, userTz) + dayOffsetLabel(utcMs, userTz, refUtcMs),
  }));
}

/** Opening and closing of F&O and commodities; the closing time moves with the exchange, so it is read from the calendar. */
export function getDerivativeSlots(market: 'FNO' | 'MCX', userTz: string, refUtcMs = Date.now()): ScheduledSlot[] {
  const exchange = market === 'MCX' ? 'MCX' as const : 'NSE' as const;
  const day = istDate(refUtcMs);
  const slots: [string, string, number][] = [
    ['open', 'At market open', sessionOpenMs(exchange, day)],
    ['close', 'At market close', sessionCloseMs({ exchange, kind: 'commodity' }, day)],
  ];
  return slots.map(([id, label, utcMs]) => ({ id, label, utcMs, localTime: fmtTime(utcMs, userTz) + dayOffsetLabel(utcMs, userTz, refUtcMs) }));
}

/** The times a user can choose for a market. */
export const getMarketSlots = (market: MarketId, userTz: string, refUtcMs = Date.now()): ScheduledSlot[] =>
  market === 'CRYPTO' ? getCryptoScheduledSlots(userTz, refUtcMs) : market === 'IN' || market === 'US' ? getStockMarketSlots(market, userTz, refUtcMs) : getDerivativeSlots(market, userTz, refUtcMs);

/**
 * Crypto runs 24/7, so scheduled notifications are anchored to the user's local
 * day in their own timezone. Each slot fires daily at the listed user-local time.
 * Slot ids are stored under `market_schedule_preferences.CRYPTO` as booleans.
 */
export const CRYPTO_SCHEDULED_SLOTS: { id: string; hour: number; minute: number; label: string }[] = [
  { id: 'morning_brief', hour: 8,  minute: 30, label: 'Morning brief' },
  { id: 'midday',        hour: 12, minute: 0, label: 'Midday summary' },
  { id: 'eod_summary',   hour: 21, minute: 0, label: 'End-of-day summary' },
];

/** Crypto scheduled slots projected to a specific user timezone, ready for UI. */
export function getCryptoScheduledSlots(userTz: string, refUtcMs = Date.now()): ScheduledSlot[] {
  return CRYPTO_SCHEDULED_SLOTS.map(({ id, hour, minute, label }) => {
    // Dispatch is anchored to IST; show it converted to the user's zone.
    const utcMs = marketDateOnUtc(refUtcMs, 'Asia/Kolkata', hour, minute);
    return {
      id, label, utcMs,
      localTime: fmtTime(utcMs, userTz),
    };
  });
}


/** Curated set of timezones to show first in pickers. */
export const COMMON_TIMEZONES = [
  'Asia/Kolkata', 'Asia/Singapore', 'Asia/Dubai', 'Asia/Tokyo', 'Asia/Hong_Kong',
  'Europe/London', 'Europe/Paris', 'Europe/Berlin',
  'America/New_York', 'America/Chicago', 'America/Los_Angeles',
  'Australia/Sydney', 'Pacific/Auckland', 'UTC',
];

export function allTimezones(): string[] {
  try {
    // @ts-ignore — supportedValuesOf is available in modern runtimes
    const list: string[] = (Intl as any).supportedValuesOf?.('timeZone') ?? [];
    if (list.length) return list;
  } catch { /* noop */ }
  return COMMON_TIMEZONES;
}

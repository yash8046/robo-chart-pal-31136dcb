// The app reads the same calendar as the server, so holidays edited in the admin
// panel reach both. Each market is checked on its own; never use one to gate another.
import { getMarketStatus as calendarStatus, type MarketRegion } from '../../supabase/functions/_shared/tradingCalendar';

export { getNextTradingDay, isStockSessionOpen, isTradingDay, startOfDayUtcInZone, stockSession, ymdLocal } from '../../supabase/functions/_shared/tradingCalendar';
export type { MarketRegion };

export type MarketStatus = {
  region: MarketRegion;
  /** True on trading days, at any hour. */
  open: boolean;
  reason: 'open' | 'weekend' | 'holiday';
  holidayName: string | null;
};

export function getMarketStatus(region: MarketRegion, ts: number = Date.now()): MarketStatus {
  return { region, ...calendarStatus(ts, region) };
}

export function getAllMarketStatuses(ts: number = Date.now()) {
  return {
    IN: getMarketStatus('IN', ts),
    US: getMarketStatus('US', ts),
    // Crypto is 24x7 — always open.
    CRYPTO: { region: 'CRYPTO' as const, open: true, reason: 'open' as const, holidayName: null },
  };
}

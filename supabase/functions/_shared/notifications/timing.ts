/** Shared with Settings; fixed reminders use IST, US session midpoint stays local. */
export const INDIA_MIDDAY_MINUTE = 12 * 60 + 20;
export function stockMiddayMinute(market: 'IN' | 'US', open: number, close: number): number {
  return market === 'IN' ? INDIA_MIDDAY_MINUTE : Math.floor((open + close) / 2);
}

/**
 * Scheduled jobs (pg_cron, UTC). Only notifications listed in Settings exist;
 * the crypto movers and top-gainers digests were removed.
 */
export const JOB_CRON = {
  // Hourly at :45 IST during India (09:45–14:45) and US sessions; paid plans only.
  portfolioMovers: '15 4,5,6,7,8,9,14,15,16,17,18,19,20 * * 1-5',
  // 17:00 IST — after India close, before US open (was 03:00 IST).
  milestones: '30 11 * * *',
};

export type ScheduleMarket = 'IN' | 'FNO' | 'MCX' | 'US' | 'CRYPTO';

/**
 * What a new account gets: opening and closing of the markets it chose. The closing message carries the
 * level of the index, so the summary half an hour later starts switched off. Commodities close near
 * midnight and start switched off as well. A special session uses the switches "open" and "close".
 * The column default of notification_preferences.market_schedule_preferences is the same.
 */
export const DEFAULT_MARKET_SCHEDULE: Record<ScheduleMarket, Record<string, boolean>> = {
  IN: { pre_open_15: false, open: true, post_open_30: false, hourly: false, midday: false, pre_close_60: false, close: true, eod_summary: false },
  FNO: { open: true, close: true },
  MCX: { open: false, close: false },
  US: { pre_open_15: false, open: true, post_open_30: false, hourly: false, midday: false, pre_close_60: false, close: true, eod_summary: false },
  CRYPTO: { morning_brief: false, midday: false, eod_summary: true },
};

/** Markets notified by default follow the account region. */
export function defaultNotificationMarkets(region: string | null | undefined): ScheduleMarket[] {
  return region === 'GLOBAL' ? ['US', 'CRYPTO'] : ['IN', 'FNO', 'CRYPTO'];
}


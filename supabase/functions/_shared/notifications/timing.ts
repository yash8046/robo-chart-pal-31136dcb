/** Shared with Settings; fixed reminders use IST, US session midpoint stays local. */
export const INDIA_MIDDAY_MINUTE = 12 * 60 + 20;
export function stockMiddayMinute(market: 'IN' | 'US', open: number, close: number): number {
  return market === 'IN' ? INDIA_MIDDAY_MINUTE : Math.floor((open + close) / 2);
}
export const DIGEST_CRON = {
  stocks: '5 7,16 * * 1-5', // 12:35 / 21:35 IST
  cryptoMovers: '10 3,7,11,15 * * *', // 08:40 / 12:40 / 16:40 / 20:40 IST
};
export const CRYPTO_MOVER_TYPES: Record<number, 'gainers' | 'losers'> = {
  8: 'gainers', 12: 'losers', 16: 'gainers', 20: 'losers',
};
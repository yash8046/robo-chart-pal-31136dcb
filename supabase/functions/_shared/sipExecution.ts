import { getNextTradingDay, targetDateToRunAt, ymdLocal, type MarketRegion } from './tradingCalendar.ts';

export function sipEligibility(plan: { status?: unknown; next_run_at?: unknown }, nowMs: number): 'due' | 'inactive' | 'scheduled' {
  if (plan.status !== 'active') return 'inactive';
  const due = typeof plan.next_run_at === 'string' ? Date.parse(plan.next_run_at) : NaN;
  return Number.isFinite(due) && due > nowMs ? 'scheduled' : 'due';
}

/** Provider failures retry in the future, never at today's already-passed opening. */
export function sipPriceRetryAt(nowMs: number, assetType: string, region: MarketRegion): string {
  if (assetType === 'crypto') return new Date(nowMs + 60 * 60_000).toISOString();
  const candidate = nowMs + 10 * 60_000;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: region === 'IN' ? 'Asia/Kolkata' : 'America/New_York', hour: 'numeric', minute: 'numeric', hour12: false }).formatToParts(new Date(candidate));
  const part = (key: string) => Number(parts.find(p => p.type === key)?.value ?? 0);
  const minute = (part('hour') % 24) * 60 + part('minute');
  const open = region === 'IN' ? 570 : 600;
  const close = region === 'IN' ? 930 : 960;
  if (getNextTradingDay(candidate, region) === candidate && minute >= open && minute < close) return new Date(candidate).toISOString();
  let cursor = candidate;
  for (let i = 0; i < 10; i++) {
    const runAt = targetDateToRunAt(ymdLocal(getNextTradingDay(cursor, region), region), 'stock', region);
    if (Date.parse(runAt) > nowMs) return runAt;
    cursor += 86_400_000;
  }
  throw new Error('No future SIP session found');
}
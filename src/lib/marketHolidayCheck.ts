// Detects whether the Indian (NSE) market is closed today by inspecting the
// freshness of Yahoo's last regular-market tick. If the latest tick is from a
// previous trading day even though it's currently a weekday during market
// hours, today is almost certainly a holiday (e.g. Maharashtra Day).
//
// Cached in-memory + sessionStorage so we only hit the network once per app
// session per region.

import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { isLikelyMarketHoliday, isStockMarketOpen } from '@/lib/tradePriceSafety';

export type MarketStatus = 'open' | 'weekend' | 'holiday' | 'after_hours' | 'unknown';

const SESSION_KEY = 'marketStatus:IN';
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

interface CachedStatus { status: MarketStatus; ts: number; date: string }

function todayKeyIST() {
  const d = new Date(Date.now() + (5 * 60 + 30) * 60_000);
  return d.toISOString().slice(0, 10);
}

function readCache(): CachedStatus | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedStatus;
    if (parsed.date !== todayKeyIST()) return null;
    if (Date.now() - parsed.ts > CACHE_TTL_MS) return null;
    return parsed;
  } catch { return null; }
}

function writeCache(status: MarketStatus) {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({ status, ts: Date.now(), date: todayKeyIST() }));
  } catch {}
}

export async function getIndianMarketStatus(): Promise<MarketStatus> {
  const cached = readCache();
  if (cached) return cached.status;

  // Weekend short-circuit (no network needed).
  const istParts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata', weekday: 'short',
  }).formatToParts(new Date());
  const weekday = istParts.find(p => p.type === 'weekday')?.value;
  if (weekday === 'Sat' || weekday === 'Sun') {
    writeCache('weekend');
    return 'weekend';
  }

  // Outside market hours → after hours (informational only, don't show banner).
  if (!isStockMarketOpen('^NSEI', 'IN')) {
    writeCache('after_hours');
    return 'after_hours';
  }

  // Within market hours on a weekday → check if Yahoo's last tick is from today.
  try {
    const data = await fetchYahooFinanceData('^NSEI', '1D', false, 'IN', true, true);
    const status: MarketStatus = isLikelyMarketHoliday(data, '^NSEI', 'IN') ? 'holiday' : 'open';
    writeCache(status);
    return status;
  } catch {
    return 'unknown';
  }
}

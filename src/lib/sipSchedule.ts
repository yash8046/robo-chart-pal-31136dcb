import { US_STOCK_SET } from '@/data/usStockUniverse';
import { knownListing } from '@/lib/symbolDirectory';
import { isStockSessionOpen, startOfDayUtcInZone, targetDateToRunAt as stockRunAt } from '../../supabase/functions/_shared/tradingCalendar';

export type SipMarketRegion = 'IN' | 'US';
export type SipAssetType = 'stock' | 'crypto';

const MARKET_ZONE: Record<SipMarketRegion, string> = {
  IN: 'Asia/Kolkata',
  US: 'America/New_York',
};

function partsInZone(ts: number, zone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date(ts));
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    weekday: get('weekday'),
    hour: Number(get('hour')) % 24,
    minute: Number(get('minute')),
  };
}

/** Shares run on the first trading day from the target on, at the time sip-cron uses; coins at 9:30 of the user's day. */
export function targetDateToRunAt(targetYmd: string, assetType: SipAssetType, region: SipMarketRegion, cryptoZone = 'Asia/Kolkata'): Date {
  if (assetType === 'stock') return new Date(stockRunAt(targetYmd, 'stock', region));
  const [y, m, d] = targetYmd.split('-').map(Number);
  return new Date(startOfDayUtcInZone(y, m - 1, d, cryptoZone) + 9.5 * 3_600_000);
}

/** The exchange trades at this moment. Holidays, half days and special sessions come from the shared calendar. */
export function isMarketOpenNow(region: SipMarketRegion, now: Date = new Date()): boolean {
  return isStockSessionOpen(now.getTime(), region);
}

export function computeNextSipExecution(input: {
  sipDay: number;
  assetType: SipAssetType;
  marketRegion: SipMarketRegion;
  userTimeZone: string;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const zone = input.assetType === 'crypto' ? input.userTimeZone : MARKET_ZONE[input.marketRegion];
  const nowParts = partsInZone(now.getTime(), zone);
  const buildTarget = (year: number, month1: number) => {
    const lastDay = new Date(Date.UTC(year, month1, 0)).getUTCDate();
    const day = Math.min(input.sipDay, lastDay);
    return `${year}-${String(month1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  };

  // BUG FIX: if the user creates a SIP while the market is OPEN right now and
  // their chosen sipDay matches today in EITHER the market zone or their local
  // zone, execute immediately. Without this, a US-stock SIP created at
  // 12:30 AM IST Saturday (= Friday 14:00 ET, market open) gets pushed to
  // Monday because the market-zone date is Friday but sipDay matches Saturday.
  if (input.assetType !== 'crypto' && isMarketOpenNow(input.marketRegion, now)) {
    const userParts = partsInZone(now.getTime(), input.userTimeZone);
    if (input.sipDay === nowParts.day || input.sipDay === userParts.day) {
      const todayYmd = `${nowParts.year}-${String(nowParts.month).padStart(2, '0')}-${String(nowParts.day).padStart(2, '0')}`;
      return { targetYmd: todayYmd, runAt: now };
    }
  }
  // Same idea for crypto: 24x7, so any "today" sipDay means run now.
  if (input.assetType === 'crypto') {
    const userParts = partsInZone(now.getTime(), input.userTimeZone);
    if (input.sipDay === userParts.day) {
      const todayYmd = `${userParts.year}-${String(userParts.month).padStart(2, '0')}-${String(userParts.day).padStart(2, '0')}`;
      return { targetYmd: todayYmd, runAt: now };
    }
  }

  let year = nowParts.year;
  let month1 = nowParts.month;
  let targetYmd = buildTarget(year, month1);
  let runAt = targetDateToRunAt(targetYmd, input.assetType, input.marketRegion, input.userTimeZone);

  if (runAt.getTime() <= now.getTime()) {
    month1 += 1;
    if (month1 > 12) { month1 = 1; year += 1; }
    targetYmd = buildTarget(year, month1);
    runAt = targetDateToRunAt(targetYmd, input.assetType, input.marketRegion, input.userTimeZone);
  }

  return { targetYmd, runAt };
}

export function detectSipStockMarket(symbol: string, explicitMarket?: SipMarketRegion, accountDefault: SipMarketRegion = 'IN'): SipMarketRegion {
  if (explicitMarket) return explicitMarket;
  const s = symbol.toUpperCase().trim();
  if (/\.(NS|BO)$/i.test(s)) return 'IN';
  // The stock list knows it; the look of a ticker does not (TCS is as short as a US symbol).
  const listed = knownListing(s)?.yahooSymbol;
  if (listed) return /\.(NS|BO)$/i.test(listed) ? 'IN' : 'US';
  return US_STOCK_SET.has(s) ? 'US' : accountDefault;
}

/** The coin as the exchange lists it. "BTC" and "BTCUSDT" used to become two separate holdings. */
export function sipCoin(symbol: string): string {
  const s = symbol.toUpperCase().trim();
  return !s || s.endsWith('USDT') ? s : `${s}USDT`;
}

export function getTimeZoneShortName(date: Date, zone: string, locale = 'en-US'): string {
  if (zone === 'Asia/Kolkata') return 'IST';
  if (zone === 'America/New_York') return 'ET';
  try {
    return new Intl.DateTimeFormat(locale, { timeZone: zone, timeZoneName: 'short' })
      .formatToParts(date)
      .find((p) => p.type === 'timeZoneName')?.value || '';
  } catch {
    return '';
  }
}

export function formatSipExecutionLabel(date: Date, region: SipMarketRegion | 'CRYPTO', userTimeZone: string, opts?: { includeUserTime?: boolean; primaryZone?: 'market' | 'user' }) {
  const zone = region === 'US' ? MARKET_ZONE.US : region === 'IN' ? MARKET_ZONE.IN : userTimeZone;
  const locale = region === 'US' ? 'en-US' : 'en-IN';
  const formatDate = (timeZone: string) => new Intl.DateTimeFormat(locale, {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone,
  }).format(date);
  const formatTime = (timeZone: string) => new Intl.DateTimeFormat(locale, {
    hour: 'numeric', minute: '2-digit', hour12: true, timeZone,
  }).format(date);
  const marketTime = formatTime(zone);
  const tag = getTimeZoneShortName(date, zone, locale);
  const marketLabel = `${marketTime}${tag ? ` ${tag}` : ''}`;
  const userTag = getTimeZoneShortName(date, userTimeZone, locale);
  const userLabel = `${formatTime(userTimeZone)}${userTag ? ` ${userTag}` : ''}`;
  const primaryZone = opts?.primaryZone ?? 'market';
  const primaryDate = formatDate(primaryZone === 'user' ? userTimeZone : zone);
  const primaryTime = primaryZone === 'user' ? userLabel : marketLabel;
  const secondaryTime = primaryZone === 'user' ? marketLabel : userLabel;
  const primary = `${primaryDate} · ${primaryTime}`;

  if (!opts?.includeUserTime || userTimeZone === zone) return primary;
  return `${primary} (${secondaryTime})`;
}
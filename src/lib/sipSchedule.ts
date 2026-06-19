import { US_STOCK_SET } from '@/data/usStockUniverse';

export type SipMarketRegion = 'IN' | 'US';
export type SipAssetType = 'stock' | 'crypto';

const MARKET_ZONE: Record<SipMarketRegion, string> = {
  IN: 'Asia/Kolkata',
  US: 'America/New_York',
};

const NSE_HOLIDAYS = new Set([
  '2025-02-26', '2025-03-14', '2025-03-31', '2025-04-10', '2025-04-14', '2025-04-18', '2025-05-01',
  '2025-08-15', '2025-08-27', '2025-10-02', '2025-10-21', '2025-10-22', '2025-11-05', '2025-12-25',
  '2026-01-26', '2026-02-17', '2026-03-03', '2026-03-21', '2026-04-01', '2026-04-03', '2026-04-14',
  '2026-05-01', '2026-05-27', '2026-08-15', '2026-09-15', '2026-10-02', '2026-10-20', '2026-11-11', '2026-12-25',
]);

const NYSE_HOLIDAYS = new Set([
  '2025-01-01', '2025-01-20', '2025-02-17', '2025-04-18', '2025-05-26', '2025-06-19', '2025-07-04',
  '2025-09-01', '2025-11-27', '2025-12-25',
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03',
  '2026-09-07', '2026-11-26', '2026-12-25',
]);

function ymdInZone(ts: number, zone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(ts));
}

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

export function startOfDayUtcInZone(year: number, month0: number, day: number, zone: string): number {
  const noonUtc = Date.UTC(year, month0, day, 12, 0, 0);
  const p = partsInZone(noonUtc, zone);
  return noonUtc - (p.hour * 60 + p.minute) * 60_000;
}

export function isTradingDay(ts: number, region: SipMarketRegion): boolean {
  const zone = MARKET_ZONE[region];
  const p = partsInZone(ts, zone);
  if (p.weekday === 'Sat' || p.weekday === 'Sun') return false;
  const holidays = region === 'IN' ? NSE_HOLIDAYS : NYSE_HOLIDAYS;
  return !holidays.has(ymdInZone(ts, zone));
}

export function getNextTradingDay(ts: number, region: SipMarketRegion): number {
  let t = ts;
  for (let i = 0; i < 30; i += 1) {
    if (isTradingDay(t, region)) return t;
    t += 86_400_000;
  }
  return ts;
}

export function targetDateToRunAt(targetYmd: string, assetType: SipAssetType, region: SipMarketRegion, cryptoZone = 'Asia/Kolkata'): Date {
  const zone = assetType === 'crypto' ? cryptoZone : MARKET_ZONE[region];
  const [y, m, d] = targetYmd.split('-').map(Number);
  const localMidnight = startOfDayUtcInZone(y, m - 1, d, zone);
  const execOffsetHours = assetType !== 'stock' ? 9.5 : region === 'US' ? 10 : 9.5;

  if (assetType !== 'stock') {
    return new Date(localMidnight + execOffsetHours * 3_600_000);
  }

  const tradingMidnight = getNextTradingDay(localMidnight, region);
  const [ty, tm, td] = ymdInZone(tradingMidnight, MARKET_ZONE[region]).split('-').map(Number);
  const cleanMidnight = startOfDayUtcInZone(ty, tm - 1, td, MARKET_ZONE[region]);
  return new Date(cleanMidnight + execOffsetHours * 3_600_000);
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
  const bare = s.replace(/\.(NS|BO)$/i, '');
  if (US_STOCK_SET.has(bare)) return 'US';
  return accountDefault;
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
  const userTime = new Intl.DateTimeFormat(locale, {
    hour: 'numeric', minute: '2-digit', hour12: true, timeZone: zone,
  }).format(date);
  const userLabel = `${formatTime(userTimeZone)}${getTimeZoneShortName(date, userTimeZone, locale) ? ` ${getTimeZoneShortName(date, userTimeZone, locale)}` : ''}`;
  const primaryZone = opts?.primaryZone ?? 'market';
  const primaryDate = formatDate(primaryZone === 'user' ? userTimeZone : zone);
  const primaryTime = primaryZone === 'user' ? userLabel : marketLabel;
  const secondaryTime = primaryZone === 'user' ? marketLabel : userLabel;
  const primary = `${primaryDate} · ${primaryTime}`;

  if (!opts?.includeUserTime || userTimeZone === zone) return primary;
  return `${primary} (${secondaryTime})`;
}
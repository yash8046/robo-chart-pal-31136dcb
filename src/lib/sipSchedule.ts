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
  // 2026 — NSE circular NSE/CMTR/71775 (Dec 12, 2025).
  '2026-01-26', '2026-03-03', '2026-03-26', '2026-03-31', '2026-04-03', '2026-04-14',
  '2026-05-01', '2026-05-28', '2026-06-26', '2026-09-14', '2026-10-02', '2026-10-20',
  '2026-11-10', '2026-11-24', '2026-12-25',
  // 2027 — provisional until the official NSE circular; weekend dates omitted.
  '2027-01-26', '2027-03-10', '2027-03-22', '2027-03-26', '2027-04-14', '2027-04-15',
  '2027-04-19', '2027-05-17', '2027-06-15', '2027-10-29',
]);

const NYSE_HOLIDAYS = new Set([
  '2025-01-01', '2025-01-20', '2025-02-17', '2025-04-18', '2025-05-26', '2025-06-19', '2025-07-04',
  '2025-09-01', '2025-11-27', '2025-12-25',
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03',
  '2026-09-07', '2026-11-26', '2026-12-25',
  // 2027 & 2028 — official NYSE Group calendar.
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18',
  '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
  '2028-01-17', '2028-02-21', '2028-04-14', '2028-05-29', '2028-06-19', '2028-07-04',
  '2028-09-04', '2028-11-23', '2028-12-25',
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

// Mon-Fri trading-day check in a given IANA zone (no holiday calendar — those
// shifts happen later in targetDateToRunAt via getNextTradingDay).
function isWeekdayInZone(ts: number, zone: string): boolean {
  const wd = partsInZone(ts, zone).weekday;
  return wd !== 'Sat' && wd !== 'Sun';
}

export function isMarketOpenNow(region: SipMarketRegion, now: Date = new Date()): boolean {
  const zone = MARKET_ZONE[region];
  const p = partsInZone(now.getTime(), zone);
  if (p.weekday === 'Sat' || p.weekday === 'Sun') return false;
  const minutes = p.hour * 60 + p.minute;
  return region === 'IN'
    ? minutes >= 9 * 60 + 15 && minutes <= 15 * 60 + 30
    : minutes >= 9 * 60 + 30 && minutes <= 16 * 60;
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
// unused isWeekdayInZone kept off — referenced by future holiday logic
void isWeekdayInZone;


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
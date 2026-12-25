import { chartSettings } from '@/lib/chartSettings';

// Lightweight-charts time can be:
//   - number (UTCTimestamp, seconds since epoch)
//   - string "YYYY-MM-DD" (BusinessDay as string)
//   - { year, month, day } (BusinessDay object)
// We always want the equivalent UTC milliseconds for Date()/Intl formatting.
export function toUtcMs(time: any): number | null {
  if (time == null) return null;
  if (typeof time === 'number') return time * 1000;
  if (typeof time === 'string') {
    // "YYYY-MM-DD" → treat as UTC midnight of that day
    const m = time.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
    const t = new Date(time).getTime();
    return isNaN(t) ? null : t;
  }
  if (typeof time === 'object' && 'year' in time && 'month' in time && 'day' in time) {
    return Date.UTC(time.year, time.month - 1, time.day);
  }
  return null;
}

/**
 * Today's regular-session market open/close, returned as UTC seconds.
 * Region 'IN' = NSE/BSE 09:15-15:30 IST.
 * Region 'US' = NYSE/Nasdaq 09:30-16:00 America/New_York (handles DST).
 */
export function todayMarketSessionUtcSec(region: 'IN' | 'US'): { open: number; close: number } {
  const now = new Date();
  if (region === 'IN') {
    // IST is fixed UTC+5:30 (no DST), so a direct shift is safe.
    const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
    const y = ist.getUTCFullYear(), m = ist.getUTCMonth(), d = ist.getUTCDate();
    return {
      open: Math.floor(Date.UTC(y, m, d, 3, 45) / 1000),   // 09:15 IST
      close: Math.floor(Date.UTC(y, m, d, 10, 0) / 1000),  // 15:30 IST
    };
  }
  // US — use Intl to derive today's NY date and current UTC offset (DST-aware).
  const nyDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now); // "YYYY-MM-DD"
  const [Y, M, D] = nyDate.split('-').map(Number);
  // Probe noon UTC of that NY date to discover the current offset (−4 EDT / −5 EST).
  const probeUtc = Date.UTC(Y, M - 1, D, 12);
  const hourInNy = +new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', hour: '2-digit', hour12: false,
  }).format(new Date(probeUtc));
  let offset = hourInNy - 12;
  if (offset > 12) offset -= 24;
  if (offset < -12) offset += 24; // typically -4 or -5
  const openMin = 9 * 60 + 30 - offset * 60;  // minutes from UTC-midnight of NY-date
  const closeMin = 16 * 60 - offset * 60;
  return {
    open: Math.floor(Date.UTC(Y, M - 1, D, 0, openMin) / 1000),
    close: Math.floor(Date.UTC(Y, M - 1, D, 0, closeMin) / 1000),
  };
}



const twelve = () => chartSettings().clock === '12';
const IST_PARTS_FMT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', hour12: false,
  year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  weekday: 'short',
});

function istParts(ms: number) {
  return IST_PARTS_FMT.formatToParts(new Date(ms))
    .reduce((a: any, x) => (a[x.type] = x.value, a), {} as Record<string, string>);
}

/**
 * TradingView-style tick label.
 * lightweight-charts passes tickMarkType: 0=Year, 1=Month, 2=DayOfMonth, 3=Time, 4=TimeWithSeconds.
 * - Year → "2025"
 * - Month → "May"
 * - DayOfMonth → "22 May"
 * - Time → "09:15"
 * - TimeWithSeconds → "09:15:30"
 */
export function formatIstTick(time: any, tickMarkType?: number): string {
  const ms = toUtcMs(time);
  if (ms == null) return '';
  const p = istParts(ms);
  const hour = Number(p.hour) % 24;
  if (twelve() && (tickMarkType === undefined || tickMarkType >= 3)) {
    return `${hour % 12 || 12}:${p.minute}${tickMarkType === 4 ? `:${p.second}` : ''} ${hour < 12 ? 'am' : 'pm'}`;
  }
  switch (tickMarkType) {
    case 0: return p.year;
    case 1: return p.month;
    case 2: return `${p.day} ${p.month}`;
    case 4: return `${p.hour}:${p.minute}:${p.second}`;
    case 3:
    default: return `${p.hour}:${p.minute}`;
  }
}

/** Verbose crosshair label with IST suffix. */
export function formatIstFull(time: any): string {
  const ms = toUtcMs(time);
  if (ms == null) return '';
  return new Date(ms).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', hour12: twelve(),
    year: 'numeric', month: 'short', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  }) + ' IST';
}

/**
 * What an intraday chart shows first: the last session that has candles, with free room after the
 * newest one. Going by the clock showed an empty chart before the open and on days without trading.
 */
export function openingRange(times: readonly number[], maxBars: number): { from: number; to: number } | null {
  const last = times.length - 1;
  if (last < 0) return null;
  let first = last;
  // Sessions are apart by hours, whatever the time zone of the exchange.
  while (first > 0 && times[first] - times[first - 1] < 6 * 3600) first--;
  const bars = Math.min(Math.max(last - first + 1, 40), Math.max(40, maxBars));
  return { from: Math.max(0, last - bars + 1) - 0.5, to: last + Math.max(4, Math.round(bars * 0.08)) };
}

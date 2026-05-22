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
    timeZone: 'Asia/Kolkata', hour12: false,
    year: 'numeric', month: 'short', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  }) + ' IST';
}

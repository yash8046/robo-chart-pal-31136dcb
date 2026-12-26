// Trading-calendar helpers for SIP scheduling.
// Used by sip-cron to roll target dates forward across weekends + exchange holidays
// while preserving the user's original monthly anchor (the upstream/Zerodha-style SIPs).
//
// Sources:
//  - NSE/BSE 2025–2026 trading holidays (official NSE calendar)
//  - NYSE 2025–2026 holidays
// Dates are written in the market's *local* calendar (YYYY-MM-DD).

// ---------- NSE / BSE (Asia/Kolkata) ----------
// YYYY-MM-DD → human-readable holiday name. Names are surfaced to users in
// the holiday popup ("Closed — Muharram") and in notification copy.
const BUILTIN_NSE_HOLIDAYS: Readonly<Record<string, string>> = {
  // 2025
  "2025-02-26": "Mahashivratri",
  "2025-03-14": "Holi",
  "2025-03-31": "Eid-ul-Fitr",
  "2025-04-10": "Mahavir Jayanti",
  "2025-04-14": "Dr. Ambedkar Jayanti",
  "2025-04-18": "Good Friday",
  "2025-05-01": "Maharashtra Day",
  "2025-08-15": "Independence Day",
  "2025-08-27": "Ganesh Chaturthi",
  "2025-10-02": "Gandhi Jayanti / Dussehra",
  "2025-10-21": "Diwali Laxmi Pujan",
  "2025-10-22": "Diwali Balipratipada",
  "2025-11-05": "Guru Nanak Jayanti",
  "2025-12-25": "Christmas",
  // 2026 — NSE circular NSE/CMTR/71775 (Dec 12, 2025). Weekend-falling
  // holidays (Feb 15, Mar 21, Aug 15) are omitted: markets are already closed.
  "2026-01-26": "Republic Day",
  "2026-03-03": "Holi",
  "2026-03-26": "Shri Ram Navami",
  "2026-03-31": "Mahavir Jayanti",
  "2026-04-03": "Good Friday",
  "2026-04-14": "Dr. Ambedkar Jayanti",
  "2026-05-01": "Maharashtra Day",
  "2026-05-28": "Bakri Id",
  "2026-06-26": "Muharram",
  "2026-09-14": "Ganesh Chaturthi",
  "2026-10-02": "Gandhi Jayanti",
  "2026-10-20": "Dussehra",
  "2026-11-10": "Diwali Balipratipada",
  "2026-11-24": "Guru Nanak Jayanti",
  "2026-12-25": "Christmas",
  // 2027 — NSE circular NSE/FAOP/78112 (Dec 22, 2026). Weekend-falling
  // festivals omitted: Mar 6, May 1, Aug 15, Sep 4, Oct 2, Oct 9, Oct 30, Nov 14, Dec 25.
  "2027-01-26": "Republic Day",
  "2027-03-10": "Id-ul-Fitr (Ramzan Id)",
  "2027-03-22": "Holi",
  "2027-03-26": "Good Friday",
  "2027-04-14": "Dr. Ambedkar Jayanti",
  "2027-04-15": "Shri Ram Navami",
  "2027-04-19": "Mahavir Jayanti",
  "2027-05-17": "Bakri Id",
  "2027-06-16": "Muharram",
  "2027-10-29": "Diwali Laxmi Pujan",
};

// ---------- NYSE (America/New_York) ----------
const NYSE_HOLIDAYS: Readonly<Record<string, string>> = {
  // 2025
  "2025-01-01": "New Year's Day",
  "2025-01-20": "Martin Luther King Jr. Day",
  "2025-02-17": "Presidents' Day",
  "2025-04-18": "Good Friday",
  "2025-05-26": "Memorial Day",
  "2025-06-19": "Juneteenth",
  "2025-07-04": "Independence Day",
  "2025-09-01": "Labor Day",
  "2025-11-27": "Thanksgiving",
  "2025-12-25": "Christmas",
  // 2026
  "2026-01-01": "New Year's Day",
  "2026-01-19": "Martin Luther King Jr. Day",
  "2026-02-16": "Presidents' Day",
  "2026-04-03": "Good Friday",
  "2026-05-25": "Memorial Day",
  "2026-06-19": "Juneteenth",
  "2026-07-03": "Independence Day (observed)",
  "2026-09-07": "Labor Day",
  "2026-11-26": "Thanksgiving",
  // 2027 & 2028 — official NYSE Group calendar (announced Dec 23, 2025).
  "2027-01-01": "New Year's Day",
  "2027-01-18": "Martin Luther King Jr. Day",
  "2027-02-15": "Presidents' Day",
  "2027-03-26": "Good Friday",
  "2027-05-31": "Memorial Day",
  "2027-06-18": "Juneteenth (observed)",
  "2027-07-05": "Independence Day (observed)",
  "2027-09-06": "Labor Day",
  "2027-11-25": "Thanksgiving",
  "2027-12-24": "Christmas (observed)",
  "2028-01-17": "Martin Luther King Jr. Day",
  "2028-02-21": "Presidents' Day",
  "2028-04-14": "Good Friday",
  "2028-05-29": "Memorial Day",
  "2028-06-19": "Juneteenth",
  "2028-07-04": "Independence Day",
  "2028-09-04": "Labor Day",
  "2028-11-23": "Thanksgiving",
  "2028-12-25": "Christmas",
  "2026-12-25": "Christmas",
};

let NSE_HOLIDAYS: Readonly<Record<string, string>> = BUILTIN_NSE_HOLIDAYS;

/**
 * Replaces the built-in Indian holiday list with the admin-managed calendar
 * (public.trading_holidays). Empty/failed loads keep the built-in list.
 */
export function setIndianHolidays(holidays: Record<string, string> | null): void {
  NSE_HOLIDAYS = holidays && Object.keys(holidays).length ? { ...holidays } : BUILTIN_NSE_HOLIDAYS;
}

export type MarketRegion = "IN" | "US";

const ZONE: Record<MarketRegion, string> = {
  IN: "Asia/Kolkata",
  US: "America/New_York",
};

/** YYYY-MM-DD of `ts` in the given IANA zone. */
function ymdInZone(ts: number, zone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(ts));
}

/** Weekday short name ("Mon"…"Sun") of `ts` in the given IANA zone. */
function weekdayInZone(ts: number, zone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: zone, weekday: "short",
  }).format(new Date(ts));
}

/**
 * A regular trading day: a weekday that is no exchange holiday. Expiries, settlement and SIP dates count
 * these days. A special session such as Muhurat trading does not make a holiday one: ask
 * isStockSessionOpen() or isMarketOpenFor() whether something trades right now.
 */
export function isTradingDay(ts: number, region: MarketRegion): boolean {
  const zone = ZONE[region];
  const wd = weekdayInZone(ts, zone);
  if (wd === "Sat" || wd === "Sun") return false;
  const ymd = ymdInZone(ts, zone);
  const holidays = region === "IN" ? NSE_HOLIDAYS : NYSE_HOLIDAYS;
  return !(ymd in holidays);
}

// ---------- Days with their own hours ----------
/** What trades together: shares of NSE and BSE, their futures and options, commodities, US shares. */
export type Segment = "IN" | "FNO" | "MCX" | "US";

/**
 * A day on which a segment has other hours than usual, in its local time. It counts on weekends and
 * holidays too: Muhurat trading is one hour on Diwali, and commodities trade in the evening of most
 * NSE holidays. A half day only ends earlier.
 */
export interface SpecialSession { segment: Segment; session_date: string; opens: string; closes: string; name: string }

const day = (segment: Segment, name: string, opens: string, closes: string, dates: string[]): SpecialSession[] =>
  dates.map((session_date) => ({ segment, session_date, opens, closes, name }));

/** Built in, so a day is right even before the admin list has loaded. Rows of that list win. */
const BUILTIN_SPECIAL: readonly SpecialSession[] = [
  // Official NYSE Group calendar: 1:00 p.m. closes.
  ...day("US", "Half day", "09:30", "13:00", ["2026-11-27", "2026-12-24", "2027-11-26", "2028-07-03", "2028-11-24"]),
  // MCX 2027: the morning is closed on these NSE holidays, the evening trades. It ends with the US market.
  ...day("MCX", "Evening session", "17:00", "23:55", ["2027-03-10"]),
  ...day("MCX", "Evening session", "17:00", "23:30", ["2027-03-22", "2027-04-14", "2027-04-15", "2027-04-19", "2027-05-17", "2027-06-16"]),
  ...day("MCX", "Morning session", "09:00", "17:00", ["2027-01-01"]),
];

const specialKey = (segment: Segment, date: string) => `${segment}:${date}`;
const byKey = (rows: readonly SpecialSession[]) => new Map(rows.map((r) => [specialKey(r.segment, r.session_date), r]));
let special = byKey(BUILTIN_SPECIAL);

/** Adds the sessions of the admin list (public.special_sessions). A failed load keeps the built-in days. */
export function setSpecialSessions(rows: readonly SpecialSession[] | null): void {
  const time = /^([01]\d|2[0-3]):[0-5]\d/;
  const valid = (rows ?? []).filter((r) => time.test(r.opens) && time.test(r.closes) && r.opens < r.closes)
    .map((r) => ({ ...r, opens: r.opens.slice(0, 5), closes: r.closes.slice(0, 5) }));
  special = byKey([...BUILTIN_SPECIAL, ...valid]);
}

export const specialSession = (segment: Segment, date: string): SpecialSession | null => special.get(specialKey(segment, date)) ?? null;

/** Regular trading hours, local time. */
const SESSION: Record<MarketRegion, [open: string, close: string]> = { IN: ["09:15", "15:30"], US: ["09:30", "16:00"] };
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export interface DaySession { open: number; close: number; /** Name of the day when it has its own hours. */ special: string | null }

/** Hours of the shares on the exchange's calendar day at `ts`. Null when they do not trade on it at all. */
export function stockSession(ts: number, region: MarketRegion): DaySession | null {
  const date = ymdInZone(ts, ZONE[region]);
  const own = specialSession(region, date);
  if (!own && !isTradingDay(ts, region)) return null;
  const [y, m, d] = date.split("-").map(Number);
  const midnight = startOfDayUtcInZone(y, m - 1, d, ZONE[region]);
  const [open, close] = own ? [own.opens, own.closes] : SESSION[region];
  return { open: midnight + minutes(open) * 60_000, close: midnight + minutes(close) * 60_000, special: own?.name ?? null };
}

/** True while the exchange trades, special sessions included. The closing minute still counts. */
export function isStockSessionOpen(ts: number, region: MarketRegion): boolean {
  const session = stockSession(ts, region);
  return !!session && ts >= session.open && ts < session.close + 60_000;
}

/** The next time the stock exchange opens after `ts`, past weekends and holidays. Null when the calendar has none within a month. */
export function nextStockSessionOpen(ts: number, region: MarketRegion): number | null {
  for (let i = 0; i < 31; i += 1) {
    const open = stockSession(ts + i * 86_400_000, region)?.open;
    if (open && open > ts) return open;
  }
  return null;
}

/** Returns the holiday name for the given region+date, or null if not a holiday. */
export function getHolidayName(ts: number, region: MarketRegion): string | null {
  const ymd = ymdInZone(ts, ZONE[region]);
  const holidays = region === "IN" ? NSE_HOLIDAYS : NYSE_HOLIDAYS;
  return holidays[ymd] ?? null;
}

/** Returns a structured per-market status, evaluated independently per region. */
export function getMarketStatus(ts: number, region: MarketRegion):
  { open: boolean; reason: "open" | "weekend" | "holiday"; holidayName: string | null }
{
  const zone = ZONE[region];
  if (specialSession(region, ymdInZone(ts, zone))) return { open: true, reason: "open", holidayName: null };
  const wd = weekdayInZone(ts, zone);
  if (wd === "Sat" || wd === "Sun") return { open: false, reason: "weekend", holidayName: null };
  const name = getHolidayName(ts, region);
  if (name) return { open: false, reason: "holiday", holidayName: name };
  return { open: true, reason: "open", holidayName: null };
}

/** Returns `ts` itself if it's a trading day, otherwise the next trading day (advances by 24h). Caps at 30 hops to avoid infinite loops on bad data. */
export function getNextTradingDay(ts: number, region: MarketRegion): number {
  let t = ts;
  for (let i = 0; i < 30; i++) {
    if (isTradingDay(t, region)) return t;
    t += 86_400_000;
  }
  return ts;
}

/** UTC ms of 00:00 local-time on (year, month0, day) in the given IANA zone (DST-safe). */
export function startOfDayUtcInZone(
  year: number, month0: number, day: number, zone: string,
): number {
  // Anchor at 12:00 UTC of that date, read back the local hour:minute,
  // and subtract that offset to land on local 00:00.
  const noonUtc = Date.UTC(year, month0, day, 12, 0, 0);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(new Date(noonUtc));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value || "0");
  const hour = get("hour") % 24; // 24 → 0 quirk on some runtimes
  const minute = get("minute");
  return noonUtc - (hour * 60 + minute) * 60_000;
}

/** YYYY-MM-DD of `ts` in the region's local calendar. */
export function ymdLocal(ts: number, region: MarketRegion): string {
  return ymdInZone(ts, ZONE[region]);
}

/**
 * Compute the next monthly target date (unshifted) given the previous cycle's
 * target date and the user's original day-of-month anchor.
 *
 *  - Adds exactly +1 month to the previous target's IN calendar month
 *  - Clamps to month-end when needed (e.g. anchor 31 → Feb 28/29)
 *  - Returns YYYY-MM-DD in the region's local calendar
 */
export function computeNextMonthlyTarget(
  prevTargetUtcMs: number,
  originalDay: number,
  region: MarketRegion,
): string {
  const zone = ZONE[region];
  const ymd = ymdInZone(prevTargetUtcMs, zone); // "YYYY-MM-DD"
  const [py, pm] = ymd.split("-").map(Number);
  const nextMonth0 = pm; // pm is 1-indexed; next month0 = pm (because pm-1+1)
  const year = py + Math.floor(nextMonth0 / 12);
  const month0 = nextMonth0 % 12;
  const lastDay = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
  const day = Math.min(originalDay, lastDay);
  return `${year}-${String(month0 + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Convert a local target date (YYYY-MM-DD) to the actual run timestamp.
 *
 * Execution is anchored AFTER the opening auction to avoid wild opening-print
 * spreads — gives the order book a few minutes to settle:
 *  - IN stocks (NSE opens 09:15 IST) → 09:30 IST  (+15 min)
 *  - US stocks (NYSE opens 09:30 ET) → 10:00 ET   (+30 min)
 *  - Crypto (24×7) → 09:30 local
 * Returns an ISO string suitable for `sip_plans.next_run_at`.
 */
export function targetDateToRunAt(
  targetYmd: string,
  assetType: "stock" | "crypto",
  region: MarketRegion,
): string {
  const zone = ZONE[region];
  const [y, m, d] = targetYmd.split("-").map(Number);
  const localMidnight = startOfDayUtcInZone(y, m - 1, d, zone);

  // Hours past local midnight for the execution clock.
  const execOffsetHours =
    assetType !== "stock" ? 9.5 :         // crypto: 09:30 local
    region === "US"       ? 10.0 :        // NYSE open + 30m
                            9.5;          // NSE open + 15m

  if (assetType !== "stock") {
    return new Date(localMidnight + execOffsetHours * 3600 * 1000).toISOString();
  }

  const tradingMidnight = getNextTradingDay(localMidnight, region);
  // Re-anchor: the +24h hops may cross DST; recompute the local 00:00 of that day.
  const tymd = ymdInZone(tradingMidnight, zone).split("-").map(Number);
  const cleanMidnight = startOfDayUtcInZone(tymd[0], tymd[1] - 1, tymd[2], zone);
  return new Date(cleanMidnight + execOffsetHours * 3600 * 1000).toISOString();
}

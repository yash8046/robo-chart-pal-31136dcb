// Client-side mirror of supabase/functions/_shared/tradingCalendar.ts.
// Evaluates EACH market independently — never use one market's status to gate
// another. Source of truth for the holiday popup and any client-side gating.

const NSE_HOLIDAYS: Readonly<Record<string, string>> = {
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
};

const NYSE_HOLIDAYS: Readonly<Record<string, string>> = {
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
  "2026-01-01": "New Year's Day",
  "2026-01-19": "Martin Luther King Jr. Day",
  "2026-02-16": "Presidents' Day",
  "2026-04-03": "Good Friday",
  "2026-05-25": "Memorial Day",
  "2026-06-19": "Juneteenth",
  "2026-07-03": "Independence Day (observed)",
  "2026-09-07": "Labor Day",
  "2026-11-26": "Thanksgiving",
  "2026-12-25": "Christmas",
};

export type MarketRegion = "IN" | "US";

const ZONE: Record<MarketRegion, string> = {
  IN: "Asia/Kolkata",
  US: "America/New_York",
};

function ymdInZone(ts: number, zone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(ts));
}

function weekdayInZone(ts: number, zone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: zone, weekday: "short",
  }).format(new Date(ts));
}

export type MarketStatus = {
  region: MarketRegion;
  open: boolean;
  reason: "open" | "weekend" | "holiday";
  holidayName: string | null;
};

/** Evaluate one market's status — INDEPENDENT of any other market. */
export function getMarketStatus(region: MarketRegion, ts: number = Date.now()): MarketStatus {
  const zone = ZONE[region];
  const wd = weekdayInZone(ts, zone);
  if (wd === "Sat" || wd === "Sun") {
    return { region, open: false, reason: "weekend", holidayName: null };
  }
  const ymd = ymdInZone(ts, zone);
  const holidays = region === "IN" ? NSE_HOLIDAYS : NYSE_HOLIDAYS;
  const name = holidays[ymd];
  if (name) return { region, open: false, reason: "holiday", holidayName: name };
  return { region, open: true, reason: "open", holidayName: null };
}

export function getAllMarketStatuses(ts: number = Date.now()) {
  return {
    IN: getMarketStatus("IN", ts),
    US: getMarketStatus("US", ts),
    // Crypto is 24x7 — always open.
    CRYPTO: { region: "CRYPTO" as const, open: true, reason: "open" as const, holidayName: null },
  };
}

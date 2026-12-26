// Loads the admin-managed calendar (holidays, special sessions) into the shared calendar module.
import { holidayRowsToMap, type HolidayRow } from "../options/settings.ts";
import { setIndianHolidays, setSpecialSessions, type SpecialSession } from "../tradingCalendar.ts";
import { withinTime } from "../withinTime.ts";

/** The calendar changes a few times a year; a function that runs every minute need not read it each time. */
const TTL_MS = 5 * 60_000;
/** An order must not wait for the calendar: after this the last known, or built-in, days count. */
const WAIT_MS = 1_500;
export const SPECIAL_COLUMNS = "segment,session_date,opens,closes,name";
export const HOLIDAY_COLUMNS = "holiday_date,exchange,name,is_full_day";

let loadedAt = 0;

/** Special sessions count only when they could be read: a backend without the table keeps the built-in days. */
export function applySpecialSessions(answer: { data: unknown; error: unknown }): void {
  if (!answer.error && Array.isArray(answer.data)) setSpecialSessions(answer.data as SpecialSession[]);
}

/** True when the holidays are fresh. False keeps what was known, so an outage never opens or closes a market. */
// deno-lint-ignore no-explicit-any
export async function loadMarketCalendar(admin: any): Promise<boolean> {
  if (Date.now() - loadedAt < TTL_MS) return true;
  const answer = await withinTime(Promise.all([
    admin.from("trading_holidays").select(HOLIDAY_COLUMNS).eq("exchange", "NSE"),
    admin.from("special_sessions").select(SPECIAL_COLUMNS),
  ]), WAIT_MS, null);
  if (!answer || answer[0].error) return false;
  setIndianHolidays(holidayRowsToMap(answer[0].data as HolidayRow[]));
  applySpecialSessions(answer[1]);
  loadedAt = Date.now();
  return true;
}

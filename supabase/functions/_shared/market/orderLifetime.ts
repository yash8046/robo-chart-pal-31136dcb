// When a waiting stock order ends. Pure, so Vitest can check it.
import { getNextTradingDay, isTradingDay, startOfDayUtcInZone, ymdLocal, type MarketRegion } from "../tradingCalendar.ts";

const DAY_MS = 86_400_000;
const CLOSE_MINUTES: Record<MarketRegion, number> = { IN: 15 * 60 + 30, US: 16 * 60 };
const ZONE: Record<MarketRegion, string> = { IN: "Asia/Kolkata", US: "America/New_York" };

export interface OrderTiming {
  created_at: string;
  expires_at: string | null;
  timeout_at: string | null;
  time_in_force: string | null;
  order_kind: string | null;
  order_category: string | null;
  allow_market_fallback: boolean | null;
}

function sessionClose(ts: number, region: MarketRegion): number {
  const [y, m, d] = ymdLocal(ts, region).split("-").map(Number);
  return startOfDayUtcInZone(y, m - 1, d, ZONE[region]) + CLOSE_MINUTES[region] * 60_000;
}

/** Close of the first trading session that is still open, or yet to open, at `ts`. */
export function nextSessionClose(ts: number, region: MarketRegion): number {
  if (isTradingDay(ts, region) && sessionClose(ts, region) > ts) return sessionClose(ts, region);
  return sessionClose(getNextTradingDay(ts + DAY_MS, region), region);
}

/**
 * Time after which the order must be cancelled, or null when it waits for as long
 * as the user holds the stock (stop-loss, target and SIP sales).
 *
 * The app does not know exchange holidays when it sets `expires_at`, so an end on
 * a closed day moves to the next session. Orders without an end (queued while the
 * market was closed) get exactly one session.
 */
export function orderEndsAt(order: OrderTiming, region: MarketRegion): number | null {
  const isLeg = order.order_category === "stop_loss" || order.order_category === "target";
  const isDay = (order.time_in_force || "DAY") === "DAY" && order.order_kind !== "sip_sell" && !isLeg;
  const set = order.expires_at ? new Date(order.expires_at).getTime() : null;
  if (!isDay) return set;
  let end = nextSessionClose(new Date(order.created_at).getTime(), region);
  if (set !== null) end = isTradingDay(set, region) ? set : nextSessionClose(set, region);
  // Old app versions ask for a market fill at the end but send no time for it, so
  // the fill can only happen in the session after.
  return order.allow_market_fallback && !order.timeout_at && set !== null ? nextSessionClose(end, region) : end;
}

// Which market message is due at a moment, who gets it and what it says. Pure: the job reads the users,
// this decides. All times come from the shared calendar, so holidays, half days, the longer F&O and
// commodity hours and special sessions such as Muhurat trading are the same here as for the orders.
import { getHolidayName, isTradingDay, nextStockSessionOpen, specialSession, stockSession, type DaySession } from "../tradingCalendar.ts";
import { allInstruments, istDate, listExpiries, nextSessionOpenMs, segmentOf, sessionCloseMs, sessionOpenMs, tradesOn } from "../options/instruments.ts";
import { cleanSym, cryptoSlotCopy, type Mover } from "../notificationCopy.ts";
import { INDIA_MIDDAY_MINUTE } from "./timing.ts";

export type NoticeMarket = "IN" | "FNO" | "MCX" | "US" | "CRYPTO";
export interface NoticeUser {
  user_id: string; user_timezone: string | null;
  selected_notification_markets: string[] | null;
  market_schedule_preferences: Record<string, Record<string, boolean>> | null;
}
/** Index level and biggest move for a text; a missing one is left out, never replaced. */
export interface NoticeFacts { index?: { name: string; price: number; changePct: number } | null; mover?: Mover | null }

interface DueSlot { market: NoticeMarket; slot: string; /** Switch in market_schedule_preferences. */ pref: string; session: DaySession | null }
export interface MarketNotice {
  key: string; userIds: string[]; markets: NoticeMarket[]; slot: string;
  title: string; body: string;
  /** Column of notification_preferences: market_open, market_close or daily_summary. */
  preference: "market_open" | "market_close" | "daily_summary";
  /** Same for a repeated run, so nobody gets it twice. */
  dedupeKey: string;
}

/** The job runs every 5 minutes; a slot is due in the run closest to it. */
const TOLERANCE_MS = 2 * 60_000;
const MIN = 60_000;
const CRYPTO_SLOTS: [id: string, minute: number][] = [["morning_brief", 8 * 60 + 30], ["midday", 12 * 60], ["eod_summary", 21 * 60]];

/** Hours of a market today, null when it does not trade. */
export function sessionToday(market: Exclude<NoticeMarket, "CRYPTO">, now: number): DaySession | null {
  if (market === "IN" || market === "US") return stockSession(now, market);
  const exchange = market === "MCX" ? "MCX" as const : "NSE" as const;
  const day = istDate(now);
  if (!tradesOn(exchange, day)) return null;
  return { open: sessionOpenMs(exchange, day), close: sessionCloseMs({ exchange, kind: "commodity" }, day), special: specialSession(segmentOf(exchange), day)?.name ?? null };
}

/** A session on a day that is otherwise closed, such as Muhurat trading. A half day is not one. */
const isExtra = (market: NoticeMarket, now: number, session: DaySession | null) =>
  !!session?.special && !isTradingDay(now, market === "US" ? "US" : "IN");

/** Every slot that is due now. Users who switched it on get it. */
export function dueSlots(now: number): DueSlot[] {
  const due: DueSlot[] = [];
  const near = (at: number) => Math.abs(now - at) <= TOLERANCE_MS;
  const istMidnight = Date.parse(`${istDate(now)}T00:00:00+05:30`);
  for (const market of ["IN", "FNO", "MCX", "US"] as const) {
    const session = sessionToday(market, now);
    if (!session) continue;
    const add = (slot: string, at: number, pref = slot) => { if (near(at)) due.push({ market, slot, pref, session }); };
    const extra = isExtra(market, now, session);
    // Nobody expects a market on a holiday, so an extra session is announced an hour before.
    if (extra && market !== "MCX") add("soon", session.open - 60 * MIN, "open");
    add("open", session.open);
    add("close", session.close);
    if (extra || market === "FNO" || market === "MCX") continue;
    add("pre_open_15", session.open - 15 * MIN);
    add("post_open_30", session.open + 30 * MIN);
    const midday = market === "IN" ? istMidnight + INDIA_MIDDAY_MINUTE * MIN : (session.open + session.close) / 2;
    if (midday > session.open && midday < session.close - 30 * MIN) add("midday", midday);
    add("pre_close_60", session.close - 60 * MIN);
    add("eod_summary", session.close + 30 * MIN);
    // The opening message covers the first hour.
    const hours = Math.round((now - session.open) / (60 * MIN));
    if (hours >= 1 && session.open + hours * 60 * MIN < session.close) add(`hourly_${hours}`, session.open + hours * 60 * MIN, "hourly");
  }
  for (const [slot, minute] of CRYPTO_SLOTS) if (near(istMidnight + minute * MIN)) due.push({ market: "CRYPTO", slot, pref: slot, session: null });
  return due;
}

export const preferenceOf = (slot: string): MarketNotice["preference"] =>
  slot === "close" || slot === "pre_close_60" ? "market_close" : slot === "midday" || slot === "eod_summary" ? "daily_summary" : "market_open";

// ------------------------------------------------------------------ words ----

const NAMES: Record<Exclude<NoticeMarket, "CRYPTO">, string> = { IN: "Indian shares", FNO: "F&O", MCX: "Commodities", US: "US shares" };
const verb = (market: NoticeMarket) => (market === "FNO" ? "is" : "are");
const zones = new Map<string, string>();
/** The zone of the user; Indian time for a zone this server does not know. */
function zoneOf(tz: string | null): string {
  const wanted = tz || "Asia/Kolkata";
  if (!zones.has(wanted)) {
    try { new Intl.DateTimeFormat("en-US", { timeZone: wanted }); zones.set(wanted, wanted); } catch { zones.set(wanted, "Asia/Kolkata"); }
  }
  return zones.get(wanted)!;
}
const clock = (at: number, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(at).replace(/\u202f/g, " ");
const pct = (n: number) => `${n > 0 ? "+" : n < 0 ? "-" : ""}${Math.abs(n).toFixed(2)}%`;

function whenText(at: number | null, now: number, tz: string): string {
  if (!at) return "";
  const day = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(ms);
  const name = day(at) === day(now) ? "today" : day(at) === day(now + 86_400_000) ? "tomorrow" : `on ${new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "long", ...(at - now > 6 * 86_400_000 ? { day: "numeric", month: "long" } : {}) } as Intl.DateTimeFormatOptions).format(at)}`;
  return `Opens again ${name} at ${clock(at, tz)}.`;
}
const nextOpen = (market: NoticeMarket, now: number) =>
  market === "FNO" ? nextSessionOpenMs("NSE", now) : market === "MCX" ? nextSessionOpenMs("MCX", now) : nextStockSessionOpen(now, market === "US" ? "US" : "IN");

const indexText = (f: NoticeFacts, word: "is at" | "ended at") =>
  f.index ? `${f.index.name} ${word} ${f.index.price.toLocaleString(f.index.name === "S&P 500" ? "en-US" : "en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}, ${pct(f.index.changePct)}.` : "";
const moverText = (f: NoticeFacts) => (f.mover && Math.abs(f.mover.ch) >= 0.01 ? `Biggest move: ${cleanSym(f.mover.sym)} ${pct(f.mover.ch)}.` : "");
const sentence = (...parts: string[]) => parts.filter(Boolean).join(" ") || "Open the app to see today's prices.";

/** Indices whose contracts end today; they stop before the other contracts. */
function expiringToday(now: number): string[] {
  const today = istDate(now);
  return allInstruments().filter((i) => i.kind === "index" && listExpiries(i, now, 1).includes(today)).map((i) => i.symbol).slice(0, 2);
}

export function noticeText(markets: NoticeMarket[], slot: string, session: DaySession | null, now: number, tz: string, facts: NoticeFacts = {}): { title: string; body: string } {
  const market = markets[0];
  if (market === "CRYPTO" || !session) return cryptoSlotCopy(slot, facts.mover);
  const until = clock(session.close, tz);
  const both = markets.includes("IN") && markets.includes("FNO");
  const extra = isExtra(market, now, session);
  const all = both ? "Shares and F&O" : NAMES[market];
  const fnoClose = both ? sessionToday("FNO", now)?.close ?? session.close : session.close;
  const hours = fnoClose === session.close ? `${all} trade${market === "FNO" && !both ? "s" : ""} until ${until}` : `Shares trade until ${until}, F&O until ${clock(fnoClose, tz)}`;

  if (slot === "soon") {
    const holiday = getHolidayName(now, market === "US" ? "US" : "IN");
    return { title: `${session.special} today at ${clock(session.open, tz)}`, body: `${hours}. ${holiday ? `Otherwise the exchange is closed today for ${holiday}.` : "Otherwise the exchange is closed today."}` };
  }
  if (slot === "open") {
    if (extra) return { title: session.special === "Evening session" ? `${all} ${verb(market)} open for the evening` : `${session.special} has started`, body: `${hours}.` };
    const title = both ? "The Indian markets are open" : `${NAMES[market]} ${verb(market)} open`;
    if (session.special) return { title: `${title}, ${session.special.toLowerCase()}`, body: `${hours} today, earlier than usual.` };
    const ending = markets.includes("FNO") ? expiringToday(now) : [];
    return { title, body: sentence(`${hours}.`, ending.length ? `${ending.join(" and ")} contracts that expire today stop at ${clock(Date.parse(`${istDate(now)}T15:30:00+05:30`), tz)}.` : "") };
  }
  if (slot === "close") {
    const again = whenText(nextOpen(market, now), now, tz);
    if (extra) return { title: session.special === "Evening session" ? `${all} ${verb(market)} closed` : `${session.special} has ended`, body: sentence(indexText(facts, "ended at"), again) };
    const later = market === "IN" ? sessionToday("FNO", now) : null;
    return {
      title: `${both ? "The Indian markets are" : `${NAMES[market]} ${verb(market)}`} closed`,
      body: sentence(indexText(facts, "ended at"), !both && later && later.close > session.close ? `F&O trades until ${clock(later.close, tz)}.` : again),
    };
  }
  const name = NAMES[market];
  const body = sentence(indexText(facts, slot === "eod_summary" ? "ended at" : "is at"), moverText(facts));
  if (slot === "pre_open_15") return { title: `${name} open in 15 minutes`, body: `${hours}.` };
  if (slot === "post_open_30") return { title: `${name}: the first 30 minutes`, body };
  if (slot === "midday") return { title: `${name} at midday`, body };
  if (slot === "pre_close_60") return { title: `${name} close in 1 hour`, body: sentence(`At ${until}.`, indexText(facts, "is at")) };
  if (slot.startsWith("hourly")) return { title: `${name} this hour`, body };
  return { title: `${name}: the day in short`, body };
}

// ------------------------------------------------------------- who gets it ----

/** Needed from outside before the texts can be written. */
export const factsFor = (due: DueSlot[]) => ({
  IN: due.some((d) => (d.market === "IN" || d.market === "FNO") && d.slot !== "soon" && d.slot !== "open" && d.slot !== "pre_open_15"),
  US: due.some((d) => d.market === "US" && d.slot !== "soon" && d.slot !== "open" && d.slot !== "pre_open_15"),
  CRYPTO: due.some((d) => d.market === "CRYPTO"),
});

/**
 * One message per user and moment. Shares and F&O that open or close together are named in one message,
 * so nobody gets two at 9:15. The text shows the clock of the user; users with the same text share a send.
 */
export function planNotices(now: number, users: readonly NoticeUser[], facts: Partial<Record<"IN" | "US" | "CRYPTO", NoticeFacts>> = {}): MarketNotice[] {
  const due = dueSlots(now);
  const notices = new Map<string, MarketNotice>();
  const texts = new Map<string, { title: string; body: string }>();
  for (const user of users) {
    const selected = user.selected_notification_markets ?? [];
    const mine = due.filter((d) => selected.includes(d.market) && user.market_schedule_preferences?.[d.market]?.[d.pref] === true);
    const tz = zoneOf(user.user_timezone);
    const has = (market: NoticeMarket, slot: string) => mine.some((d) => d.market === market && d.slot === slot);
    for (const { market, slot, session } of mine) {
      // The message about the shares names F&O as well when both do the same thing at the same time.
      if (market === "FNO" && has("IN", slot)) continue;
      const markets: NoticeMarket[] = market === "IN" && has("FNO", slot) ? ["IN", "FNO"] : [market];
      const name = `${markets.join("+")}_${slot}`;
      const region = market === "US" || market === "CRYPTO" ? market : "IN";
      const text = texts.get(`${name}_${tz}`) ?? noticeText(markets, slot, session, now, tz, facts[region]);
      texts.set(`${name}_${tz}`, text);
      const key = `${name}|${text.title}|${text.body}`;
      const notice = notices.get(key) ?? {
        key, userIds: [], markets, slot, ...text, preference: preferenceOf(slot),
        // Without the text: the same slot is one message, also when a price in it has changed since.
        dedupeKey: `${market}_${slot}_${istDate(now)}`,
      };
      notice.userIds.push(user.user_id);
      notices.set(key, notice);
    }
  }
  return [...notices.values()];
}

/** Conditions for market_session_due_users(): the database returns only users with one of these switched on. */
export const dueConditions = (now: number) => dueSlots(now).map((d) => ({ kind: d.market === "CRYPTO" ? "crypto" : "stock", market: d.market, pref: d.pref }));

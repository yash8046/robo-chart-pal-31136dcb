// Words of the notifications.
//
// Rules:
//   1. The title says what happened, the body gives the number. Nothing else.
//   2. No emoji, no teaser, no "Hi name". People read this on a lock screen.
//   3. At most one symbol in the title and three in the body.
//   4. Observations only: never advice, never pressure ("before it gets worse").

export type Region = "IN" | "US" | "CRYPTO";
export interface Mover { sym: string; name?: string; ch: number; price?: number }

const pct = (n: number) => `${n > 0 ? "+" : n < 0 ? "-" : ""}${Math.abs(n).toFixed(2)}%`;
export const cleanSym = (s: string) => s.replace(/\.NS$|\.BO$/i, "").replace(/USDT$|USDC$|BUSD$/i, "");

// ------------------------------------------------------------ market times ----

export interface MarketLabel { emoji: string; label: string }

const biggestMove = (top?: Mover | null) =>
  top && Math.abs(top.ch) >= 0.01 ? `Biggest move: ${cleanSym(top.sym)} ${pct(top.ch)}.` : "";

const SLOT_TITLES: Record<string, (market: string) => string> = {
  pre_open_15: (m) => `${m} opens in 15 minutes`,
  open: (m) => `${m} is open`,
  post_open_30: (m) => `${m}: first 30 minutes`,
  midday: (m) => `${m}: midday`,
  pre_close_60: (m) => `${m} closes in 1 hour`,
  close: (m) => `${m} is closed`,
  eod_summary: (m) => `${m}: the day in short`,
};

export function marketSlotCopy(slotId: string, m: MarketLabel, top?: Mover | null): { title: string; body: string } {
  return {
    title: (SLOT_TITLES[slotId] ?? SLOT_TITLES.eod_summary)(m.label),
    body: biggestMove(top) || "Open the app to see today's prices.",
  };
}

export function hourlyMoversCopy(m: MarketLabel, top?: Mover | null) {
  if (!top) return { title: `${m.label}: this hour`, body: "Open the app to see today's prices." };
  return { title: `${cleanSym(top.sym)} ${pct(top.ch)}`, body: `Biggest move in ${m.label} this hour.` };
}

function istHourNow(): number {
  const h = parseInt(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }).format(new Date()), 10);
  return Number.isFinite(h) ? h : 12;
}

const CRYPTO_TITLES: Record<string, string> = {
  morning_brief: "Crypto this morning", midday: "Crypto at midday", afternoon_check: "Crypto this afternoon", eod_summary: "Crypto: the day in short",
};

export function cryptoSlotCopy(slotId: string, top?: Mover | null) {
  // "sub_" slots replace a stock message on a day that market is closed. The title follows
  // the hour in India, not the name of the replaced slot.
  let slot = slotId;
  if (slotId.startsWith("sub_")) {
    const h = istHourNow();
    slot = h < 11 ? "morning_brief" : h < 16 ? "midday" : h < 20 ? "afternoon_check" : "eod_summary";
  }
  return { title: CRYPTO_TITLES[slot] ?? CRYPTO_TITLES.eod_summary, body: biggestMove(top) || "Open the app to see today's prices." };
}

// --------------------------------------------- the user's own shares and coins ----

export interface SimpleMover { display: string; changePct: number }

const list = (movers: SimpleMover[]) => movers.slice(0, 3).map((m) => `${cleanSym(m.display)} ${pct(m.changePct)}`).join(", ");

function moversCopy(movers: SimpleMover[], where: string): { title: string; body: string } {
  if (!movers.length) return { title: `Prices moved ${where}`, body: "Open the app to see today's prices." };
  if (movers.length === 1) return { title: `${cleanSym(movers[0].display)} ${pct(movers[0].changePct)} today`, body: `It is ${where}.` };
  return { title: `${movers.length} big moves ${where}`, body: `${list(movers)}.` };
}

export const watchlistCopy = (movers: SimpleMover[]) => moversCopy(movers, "in your watchlist");
export const portfolioCopy = (movers: SimpleMover[]) => moversCopy(movers, "in your practice portfolio");

// ----------------------------------------------------------------- orders ----

const units = (n: number) => Number(n).toLocaleString("en-IN", { maximumFractionDigits: 6 });

export function orderFillCopy(opts: {
  category: "stop_loss" | "target" | "limit" | "queued";
  symbol: string;
  side: "buy" | "sell";
  quantity: number;
  fillPriceText: string;
  /** Signed text such as "-₹120.00"; only for a closed position. */
  pnlText?: string | null;
}): { title: string; body: string } {
  const what = opts.category === "stop_loss" ? "Stop-loss reached" : opts.category === "target" ? "Target reached" : "Order filled";
  return {
    title: `${what}: ${cleanSym(opts.symbol)}`,
    body: `${opts.side === "sell" ? "Sold" : "Bought"} ${units(opts.quantity)} at ${opts.fillPriceText}.${opts.pnlText ? ` Result ${opts.pnlText}.` : ""} Practice trade.`,
  };
}

const END_REASONS: Record<string, string> = {
  expired: "The time you set for it is over.",
  expired_eod: "The price was not reached before the market closed.",
  timeout_no_fill: "The price was not reached in the time you set.",
  ioc_not_triggered: "The price was not available at once.",
};

/** The order ended without a trade. The cash it had reserved is free again. */
export function orderEndedCopy(o: { symbol: string; side: "buy" | "sell"; quantity: number; priceText: string; reason: string }) {
  return {
    title: `Order not filled: ${cleanSym(o.symbol)}`,
    body: `${o.side === "sell" ? "Sell" : "Buy"} ${units(o.quantity)} at ${o.priceText}. ${END_REASONS[o.reason] ?? "The order was closed."}`,
  };
}

// ------------------------------------------------------------ price alerts ----

export function priceAlertCopy(a: { symbol: string; condition: "above" | "below"; label: string; nowText: string }) {
  return {
    title: `${cleanSym(a.symbol)} ${a.condition === "above" ? "rose to" : "fell to"} ${a.label}`,
    body: `Your price alert was reached. Now ${a.nowText}.`,
  };
}

// ---------------------------------------------------------------- the plan ----

const PLAN_NAMES: Record<string, string> = {
  starter_plus: "Basic", trader: "Pro", pro: "Elite",
  algo_99: "Basic", algo_299: "Pro", algo_499: "Elite",
  algo_99_yearly: "Basic", algo_299_yearly: "Pro", algo_499_yearly: "Elite",
  base_yearly: "Basic", pro_yearly: "Pro", elite_yearly: "Elite",
};
/** Name the customer knows for a stored plan key or a product id. */
export const planName = (key: string | null | undefined): string | null => (key ? PLAN_NAMES[key] ?? null : null);

export function planEndingCopy(plan: string, daysLeft: number) {
  return {
    title: `Your ${planName(plan) ?? "paid"} plan ends ${daysLeft <= 1 ? "tomorrow" : `in ${daysLeft} days`}`,
    body: "It will not renew by itself. Your trades and history stay; you can renew in the app.",
  };
}

export function planEndedCopy(plan: string) {
  return {
    title: `Your ${planName(plan) ?? "paid"} plan has ended`,
    body: "You are on the free plan now. Your trades and history are still there.",
  };
}

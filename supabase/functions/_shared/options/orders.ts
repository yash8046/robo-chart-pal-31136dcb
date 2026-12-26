// F&O practice limit and bracket orders. Pure: callers supply server-computed market
// inputs; every fill price comes from priceLeg (the same Black-Scholes model as the chain).
// Locked funds live in account.blocked so cash, margin and order locks commit atomically.
import { isTradingDay } from '../tradingCalendar.ts';
import { findInstrument, isFnoMarketOpen, isMarketOpenFor, istDate, sessionCloseMs, tradesOn, type FnoInstrument } from './instruments.ts';
import { hasContractPrice, type MarketInputs } from './chain.ts';
import { availableCash, closableLots, closeFnoPosition, executeFnoOrder, legCharges, openFnoPosition, priceLeg, requiredMargin, sameContract, type ClosedFnoPosition, type FnoAccount, type FnoPosition } from './ledger.ts';
import type { LegSpec, Side } from './strategy.ts';

export type OrderCategory = 'limit' | 'bracket_entry' | 'stop_loss' | 'target';
export type OrderStatus = 'pending' | 'open' | 'filled' | 'partially_filled' | 'cancelled' | 'rejected';
export type TimeInForce = 'DAY' | 'IOC';

export interface FnoOrder {
  id: string;
  instrument: string;
  expiry: string;
  kind: 'option' | 'future';
  option_type: 'CE' | 'PE' | null;
  strike: number | null;
  side: Side;
  lots: number;
  lot_size: number;
  order_category: OrderCategory;
  /** Trigger premium (limit entry, or the SL/target level for bracket exits). */
  limit_price: number | null;
  stop_loss_price: number | null;
  target_price: number | null;
  time_in_force: TimeInForce;
  status: OrderStatus;
  locked_amount: number;
  /** IST session date the order is live for (DAY orders expire at its close). */
  trading_day: string;
  executed_price: number | null;
  executed_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  parent_order_id: string | null;
  bracket_group_id: string | null;
  position_id: string | null;
  created_at: string;
  metadata: Record<string, unknown>;
  /** After-market order lifecycle (parked until the next session open). */
  is_amo?: boolean;
  amo_status?: 'parked' | 'released' | 'rejected' | 'expired' | 'cancelled' | null;
  amo_group_id?: string | null;
  parked_session?: string | null;
  release_at?: string | null;
  /** Live-fill tracking (server-written; lots filled so far and VWAP). */
  filled_qty?: number;
  remaining_qty?: number | null;
  avg_fill_price?: number | null;
}

export interface OrderEvent {
  orderId: string;
  type: 'filled' | 'cancelled' | 'rejected';
  category: OrderCategory;
  label: string;
  price?: number;
  reason?: string;
  /** Profit booked when the fill closed lots that were held. */
  realized?: number;
  /** How many of the filled lots closed a holding, and how many opened or added. */
  closedLots?: number;
  openedLots?: number;
}

export interface TradeRow {
  position_id: string; instrument: string; expiry: string; strategy_name: string | null;
  legs: unknown; exit_prices: number[]; settle_spot: number | null; charges: number; realized: number;
  reason: 'square_off' | 'expiry_settlement' | 'stop_loss' | 'target'; opened_at: string; closed_at: string;
}

export const ACTIVE_STATUSES: readonly OrderStatus[] = ['pending', 'open'];
export const isActive = (o: Pick<FnoOrder, 'status'>) => o.status === 'pending' || o.status === 'open';

const r2 = (n: number) => Math.round(n * 100) / 100;
const iso = (ms: number) => new Date(ms).toISOString();
const noonIst = (ymd: string) => Date.parse(`${ymd}T12:00:00+05:30`);
const addDays = (ymd: string, n: number) => { const d = new Date(`${ymd}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const isSessionDay = (ymd: string) => isTradingDay(noonIst(ymd), 'IN');

export const orderLeg = (o: Pick<FnoOrder, 'kind' | 'option_type' | 'strike' | 'side' | 'lots'>): LegSpec => ({ kind: o.kind, optionType: o.option_type ?? undefined, strike: o.strike ?? undefined, side: o.side, lots: o.lots });

export const contractLabel = (o: Pick<FnoOrder, 'instrument' | 'kind' | 'strike' | 'option_type'>) => `${o.instrument} ${o.kind === 'future' ? 'FUT' : `${o.strike} ${o.option_type}`}`;

export const roundToTick = (price: number, tick: number) => Math.round(Math.round(price / tick) * tick * 100) / 100;

/** Limit entries: buy when the premium falls to/below the limit, sell when it rises to/above. */
export function limitTriggered(side: Side, price: number, limit: number): boolean {
  return side === 'buy' ? price <= limit : price >= limit;
}

/** Bracket exits on the position's premium: inverted for short (sold) positions. */
export function exitTriggered(category: 'stop_loss' | 'target', positionSide: Side, price: number, level: number): boolean {
  const long = positionSide === 'buy';
  if (category === 'stop_loss') return long ? price <= level : price >= level;
  return long ? price >= level : price <= level;
}

/** Long: SL < price < target. Short: target < price < SL. Returns an error message or null. */
export function validateBracketLevels(side: Side, price: number, stopLoss: number, target: number): string | null {
  if (!(stopLoss > 0) || !(target > 0)) return 'Stop-loss and target must be above zero.';
  if (side === 'buy' && !(stopLoss < price && price < target)) return `For a buy, stop-loss must be below and target above the current premium (${price.toFixed(2)}).`;
  if (side === 'sell' && !(target < price && price < stopLoss)) return `For a sell, target must be below and stop-loss above the current premium (${price.toFixed(2)}).`;
  return null;
}

/** Funds locked for a resting limit: buy options lock premium + charges; shorts and futures lock the margin estimate + charges. */
export function limitLock(leg: LegSpec, limit: number, inst: FnoInstrument, expiry: string, market: MarketInputs, marginPct?: number): number {
  const units = leg.lots * inst.lotSize;
  const charges = legCharges(leg.kind, leg.side, limit, units);
  if (leg.kind === 'option' && leg.side === 'buy') return r2(limit * units + charges);
  return r2(requiredMargin([{ ...leg, entryPrice: limit }], inst.lotSize, expiry, { ...market, spot: leg.kind === 'future' ? limit : market.spot }, marginPct) + charges);
}

/** Funds an order locks in this account. Lots that close a holding need no margin of their own, only
 *  charges; lots already promised to another waiting order are not counted twice. */
export function orderLock(account: FnoAccount, orders: FnoOrder[], leg: LegSpec, limit: number, inst: FnoInstrument, expiry: string, market: MarketInputs, marginPct?: number, ownId?: string): { lock: number; closingLots: number } {
  const promised = orders.reduce((sum, o) => o.id !== ownId && isActive(o) && o.order_category === 'limit' && o.instrument === inst.symbol && o.expiry === expiry && o.side === leg.side && sameContract(orderLeg(o), leg)
    ? sum + (Number(o.metadata?.closingLots) || 0) : sum, 0);
  const closingLots = Math.min(leg.lots, Math.max(0, closableLots(account, { instrument: inst.symbol, expiry, lotSize: inst.lotSize }, leg) - promised));
  const openLots = leg.lots - closingLots;
  const lock = (openLots > 0 ? limitLock({ ...leg, lots: openLots }, limit, inst, expiry, market, marginPct) : 0)
    + (closingLots > 0 ? legCharges(leg.kind, leg.side, limit, closingLots * inst.lotSize) : 0);
  return { lock: r2(lock), closingLots };
}

/** Session an order placed now belongs to: today until the exchange closes on a trading day (15:45 IST,
 *  commodities late in the evening), else the next trading day. */
export function sessionDayFor(nowMs: number, inst?: Pick<FnoInstrument, 'exchange' | 'kind'>): string {
  let d = istDate(nowMs);
  if (tradesOn(inst?.exchange, d) && nowMs < sessionCloseMs(inst, d)) return d;
  for (let i = 0; i < 15; i++) { d = addDays(d, 1); if (tradesOn(inst?.exchange, d)) return d; }
  return d;
}

/** Regular trading day an after-market order waits for. It is released at 9:12, so an evening session is skipped. */
export function amoDayFor(nowMs: number, inst?: Pick<FnoInstrument, 'exchange' | 'kind'>): string {
  let d = sessionDayFor(nowMs, inst);
  for (let i = 0; i < 15 && !isSessionDay(d); i++) d = addDays(d, 1);
  return d;
}

/** Actual last trading day for an expiry date (walks back over holidays added later). */
export function effectiveExpiryDay(expiry: string): string {
  let d = expiry;
  for (let i = 0; i < 10 && !isSessionDay(d); i++) d = addDays(d, -1);
  return d;
}

export function lockFunds(account: FnoAccount, amount: number): FnoAccount {
  const next = { ...account, blocked: r2(account.blocked + amount) };
  if (availableCash(next) < 0) throw new Error('Not enough virtual funds to lock for this order.');
  return next;
}
export const releaseFunds = (account: FnoAccount, amount: number): FnoAccount => ({ ...account, blocked: r2(Math.max(0, account.blocked - amount)) });

export function tradeRow(closed: ClosedFnoPosition, settleSpot: number | null = null): TradeRow {
  return {
    position_id: closed.id, instrument: closed.instrument, expiry: closed.expiry, strategy_name: closed.strategyName ?? null,
    legs: closed.legs, exit_prices: closed.exitPrices, settle_spot: settleSpot, charges: r2(closed.entryCharges + closed.exitCharges),
    realized: closed.realized, reason: closed.reason === 'expiry' ? 'expiry_settlement' : closed.reason,
    opened_at: iso(closed.openedAt), closed_at: iso(closed.closedAt),
  };
}

export interface BookResult { account: FnoAccount; orders: FnoOrder[]; changed: FnoOrder[]; trades: TradeRow[]; events: OrderEvent[] }

class Book {
  orders: FnoOrder[];
  changed = new Map<string, FnoOrder>();
  trades: TradeRow[] = [];
  events: OrderEvent[] = [];
  constructor(public account: FnoAccount, orders: FnoOrder[]) { this.orders = orders.map(o => ({ ...o })); }
  update(id: string, patch: Partial<FnoOrder>) {
    const i = this.orders.findIndex(o => o.id === id);
    if (i < 0) return;
    this.orders[i] = { ...this.orders[i], ...patch };
    this.changed.set(id, this.orders[i]);
  }
  add(order: FnoOrder) { this.orders.push(order); this.changed.set(order.id, order); }
  cancel(o: FnoOrder, reason: string, nowMs: number, notify = true) {
    if (o.locked_amount > 0) this.account = releaseFunds(this.account, o.locked_amount);
    this.update(o.id, { status: 'cancelled', cancel_reason: reason, cancelled_at: iso(nowMs), locked_amount: 0 });
    if (notify) this.events.push({ orderId: o.id, type: 'cancelled', category: o.order_category, label: contractLabel(o), reason });
  }
  result(): BookResult { return { account: this.account, orders: this.orders, changed: [...this.changed.values()], trades: this.trades, events: this.events }; }
}

/** Lots this waiting exit order can still close. */
const exitLots = (book: Book, o: FnoOrder) => Math.min(o.lots, closableLots(book.account, { instrument: o.instrument, expiry: o.expiry, lotSize: o.lot_size }, orderLeg(o)));

/** An order placed only to close a holding. It must never open the other side once that is gone. */
const isExitOnly = (o: FnoOrder) => o.order_category === 'limit' && o.metadata?.exitOnly === true;

const openFor = (inst: FnoInstrument | undefined, nowMs: number) => (inst ? isMarketOpenFor(inst, nowMs) : isFnoMarketOpen(nowMs));
/** When the last session of a contract is over. */
const contractOver = (inst: FnoInstrument | undefined, expiry: string, nowMs: number) => {
  const day = effectiveExpiryDay(expiry);
  return sessionCloseMs(inst, day, day) <= nowMs;
};

/** Cancels waiting exits whose holding is gone: bracket levels and limit orders placed to close. */
function cancelOrphanExits(book: Book, nowMs: number) {
  const open = new Set(book.account.positions.map(p => p.id));
  for (const o of [...book.orders]) {
    if (!isActive(o)) continue;
    if ((o.order_category === 'stop_loss' || o.order_category === 'target') && (!o.position_id || !open.has(o.position_id))) book.cancel(o, 'position_closed', nowMs, false);
    else if (isExitOnly(o) && exitLots(book, o) === 0) book.cancel(o, 'position_closed', nowMs);
  }
}

/** Holiday reschedule + DAY expiry; runs whether or not the market is open. */
function maintain(book: Book, nowMs: number) {
  for (const o of [...book.orders]) {
    if (!isActive(o)) continue;
    if (o.order_category === 'stop_loss' || o.order_category === 'target') continue; // live with the position until expiry
    let day = o.trading_day;
    if (o.time_in_force === 'IOC') { book.cancel(o, 'ioc_not_triggered', nowMs); continue; }
    if (!isSessionDay(day)) {
      // Session became a holiday (admin calendar edit): carry to the next trading day.
      for (let i = 0; i < 15 && !isSessionDay(day); i++) day = addDays(day, 1);
      if (day > o.expiry) { book.cancel(o, 'contract_expired', nowMs); continue; }
      book.update(o.id, { trading_day: day, status: 'pending' });
      continue;
    }
    const inst = findInstrument(o.instrument);
    if (nowMs >= sessionCloseMs(inst, day) || contractOver(inst, o.expiry, nowMs)) book.cancel(o, 'day_expired', nowMs);
  }
}

export interface BookContext {
  nowMs: number;
  /** Server-computed market inputs for an instrument, or null when unavailable. */
  market: (symbol: string) => MarketInputs | null;
  marginPct?: number;
  /** Kill switch: all automated fills, including bracket exits, are paused. */
  entriesBlocked?: boolean;
}

function closeWith(book: Book, position: FnoPosition, exitPrices: number[], reason: ClosedFnoPosition['reason'], nowMs: number): ClosedFnoPosition {
  book.account = closeFnoPosition(book.account, position.id, exitPrices, reason, nowMs);
  const closed = book.account.history[0];
  book.trades.push(tradeRow(closed));
  return closed;
}

function evaluate(book: Book, ctx: BookContext) {
  const { nowMs } = ctx;
  const today = istDate(nowMs);
  for (const snapshot of [...book.orders]) {
    const o = book.orders.find(x => x.id === snapshot.id);
    if (!o || !isActive(o) || ctx.entriesBlocked) continue;
    const inst = findInstrument(o.instrument);
    // Each order follows the hours of its own exchange.
    if (!inst || !openFor(inst, nowMs)) continue;
    const market = ctx.market(o.instrument);
    if (!market) continue;
    if (o.order_category === 'limit') {
      if (o.trading_day !== today) continue;
      if (o.status === 'pending') book.update(o.id, { status: 'open' });
      if (ctx.entriesBlocked) continue;
      const leg = orderLeg(o);
      if (!hasContractPrice(leg, o.expiry, market)) continue;
      const price = priceLeg(leg, inst, o.expiry, market);
      if (!limitTriggered(o.side, price, (o.limit_price ?? NaN))) continue;
      const lots = isExitOnly(o) ? exitLots(book, o) : o.lots;
      if (lots === 0) { book.cancel(o, 'position_closed', nowMs); continue; }
      const before = book.account;
      book.account = releaseFunds(book.account, o.locked_amount);
      try {
        const savedMargin = Number(o.metadata.marginPct);
        const done = executeFnoOrder(book.account, { id: crypto.randomUUID(), inst: { ...inst, lotSize: o.lot_size }, expiry: o.expiry, legs: [{ ...leg, lots, id: crypto.randomUUID(), entryPrice: price }], market, marginPct: Number.isFinite(savedMargin) && savedMargin >= 0.05 && savedMargin <= 1 ? savedMargin : ctx.marginPct });
        book.account = done.account;
        for (const c of done.closed) book.trades.push(tradeRow(c));
        book.update(o.id, { status: 'filled', lots, executed_price: price, executed_at: iso(nowMs), locked_amount: 0, position_id: done.positionId ?? done.closed[0]?.id ?? null });
        book.events.push({ orderId: o.id, type: 'filled', category: 'limit', label: contractLabel(o), price, closedLots: done.closedLots, openedLots: done.openedLots, ...(done.realized === null ? {} : { realized: done.realized }) });
        cancelOrphanExits(book, nowMs);
      } catch (e) {
        book.account = releaseFunds(before, o.locked_amount);
        book.update(o.id, { status: 'rejected', cancel_reason: (e as Error).message, cancelled_at: iso(nowMs), locked_amount: 0 });
        book.events.push({ orderId: o.id, type: 'rejected', category: 'limit', label: contractLabel(o), reason: (e as Error).message });
      }
    } else if (o.order_category === 'stop_loss' || o.order_category === 'target') {
      const position = book.account.positions.find(p => p.id === o.position_id);
      if (!position) { book.cancel(o, 'position_closed', nowMs, false); continue; }
      if (contractOver(inst, position.expiry, nowMs)) continue;
      if (!position.legs.every(l => hasContractPrice(l, position.expiry, market))) continue;
      const leg = position.legs[0];
      const price = priceLeg(leg, inst, position.expiry, market);
      if (!exitTriggered(o.order_category, leg.side, price, (o.limit_price ?? NaN))) continue;
      const closed = closeWith(book, position, position.legs.map(l => priceLeg(l, inst, position.expiry, market)), o.order_category, nowMs);
      // The position can be smaller than when the bracket was placed: part of it may have been sold.
      book.update(o.id, { status: 'filled', lots: leg.lots, executed_price: price, executed_at: iso(nowMs) });
      book.events.push({ orderId: o.id, type: 'filled', category: o.order_category, label: contractLabel(o), price, realized: closed.realized, closedLots: leg.lots, openedLots: 0 });
      for (const sib of [...book.orders]) if (sib.id !== o.id && sib.bracket_group_id === o.bracket_group_id && isActive(sib)) book.cancel(sib, 'oco', nowMs, false);
      cancelOrphanExits(book, nowMs);
    }
  }
}

/** Expires/reschedules resting orders, then fills any whose trigger holds at the server price. */
export function runOrderBook(account: FnoAccount, orders: FnoOrder[], ctx: BookContext): BookResult {
  const book = new Book(account, orders);
  cancelOrphanExits(book, ctx.nowMs);
  maintain(book, ctx.nowMs);
  evaluate(book, ctx);
  return book.result();
}

export interface LimitInput { id: string; inst: FnoInstrument; expiry: string; leg: LegSpec; limitPrice: number; timeInForce: TimeInForce; market: MarketInputs }

/** Places a limit entry, locking funds; marketable orders fill immediately, IOC cancels otherwise. */
export function placeLimitOrder(account: FnoAccount, orders: FnoOrder[], input: LimitInput, ctx: BookContext): BookResult {
  const { nowMs } = ctx;
  const { inst, expiry, leg, timeInForce } = input;
  const limit = roundToTick(input.limitPrice, inst.tickSize);
  if (!(limit > 0)) throw new Error('Enter a limit premium above zero.');
  const open = openFor(inst, nowMs);
  if (timeInForce === 'IOC' && !open) throw new Error('IOC orders need an open market. Use DAY to queue for the next session.');
  const day = sessionDayFor(nowMs, inst);
  if (day > expiry || contractOver(inst, expiry, nowMs)) throw new Error('This contract expires before the order could trade.');
  const { lock, closingLots } = orderLock(account, orders, leg, limit, inst, expiry, input.market, ctx.marginPct);
  // An order that only closes may always be placed, like a square-off, even when cash is used up.
  const exitOnly = closingLots === leg.lots;
  const book = new Book(exitOnly && availableCash(account) < lock ? { ...account, blocked: r2(account.blocked + lock) } : lockFunds(account, lock), orders);
  const order: FnoOrder = {
    id: input.id, instrument: inst.symbol, expiry, kind: leg.kind, option_type: leg.optionType ?? null, strike: leg.strike ?? null,
    side: leg.side, lots: leg.lots, lot_size: inst.lotSize, order_category: 'limit', limit_price: limit, stop_loss_price: null, target_price: null,
    time_in_force: timeInForce, status: open ? 'open' : 'pending', locked_amount: lock, trading_day: day, executed_price: null, executed_at: null,
    cancelled_at: null, cancel_reason: null, parent_order_id: null, bracket_group_id: null, position_id: null, created_at: iso(nowMs), metadata: { marginPct: ctx.marginPct, closingLots, exitOnly },
  };
  book.add(order);
  if (open) {
    evaluate(book, { ...ctx, market: s => (s === inst.symbol ? input.market : ctx.market(s)) });
    const now = book.orders.find(o => o.id === order.id);
    if (timeInForce === 'IOC' && now && isActive(now)) book.cancel(now, 'ioc_not_triggered', nowMs);
  }
  return book.result();
}

/** Moves a resting limit order (live or parked AMO) to a new price, re-locking funds.
 *  A price that is now marketable fills at the server price, as a new order would. */
export function modifyLimitOrder(account: FnoAccount, orders: FnoOrder[], orderId: string, limitPrice: number, inst: FnoInstrument, market: MarketInputs, ctx: BookContext): BookResult {
  const o = orders.find(x => x.id === orderId);
  if (!o || !isActive(o) || o.order_category !== 'limit') throw new Error('This order is no longer open.');
  const limit = roundToTick(limitPrice, inst.tickSize);
  if (!(limit > 0)) throw new Error('Enter a limit premium above zero.');
  const released = releaseFunds(account, o.locked_amount);
  const { lock, closingLots } = orderLock(released, orders, orderLeg(o), limit, { ...inst, lotSize: o.lot_size }, o.expiry, market, ctx.marginPct, o.id);
  const exitOnly = isExitOnly(o) || closingLots === o.lots;
  const book = new Book(exitOnly && availableCash(released) < lock ? { ...released, blocked: r2(released.blocked + lock) } : lockFunds(released, lock), orders);
  book.update(o.id, { limit_price: limit, locked_amount: lock, metadata: { ...o.metadata, marginPct: ctx.marginPct, closingLots, exitOnly } });
  evaluate(book, { ...ctx, market: s => (s === o.instrument ? market : ctx.market(s)) });
  return book.result();
}

export interface BracketInput { entryOrderId: string; positionId: string; inst: FnoInstrument; expiry: string; leg: LegSpec; stopLoss: number; target: number; market: MarketInputs }

/** Market entry plus OCO stop-loss and target exits on the position premium. */
export function placeBracketOrder(account: FnoAccount, orders: FnoOrder[], input: BracketInput, ctx: BookContext): BookResult {
  const { nowMs } = ctx;
  const { inst, expiry, leg, market } = input;
  if (!openFor(inst, nowMs)) throw new Error('Bracket orders enter at market and need an open session.');
  if (closableLots(account, { instrument: inst.symbol, expiry, lotSize: inst.lotSize }, leg) > 0) throw new Error(`You already hold the other side of this contract. Close it with a market or limit order first, then place the bracket.`);
  const price = priceLeg(leg, inst, expiry, market);
  const sl = roundToTick(input.stopLoss, inst.tickSize), target = roundToTick(input.target, inst.tickSize);
  const invalid = validateBracketLevels(leg.side, price, sl, target);
  if (invalid) throw new Error(invalid);
  const opened = openFnoPosition(account, { id: input.positionId, inst, expiry, legs: [{ ...leg, id: crypto.randomUUID(), entryPrice: price }], strategyName: 'Bracket', market, marginPct: ctx.marginPct });
  const book = new Book(opened, orders);
  const groupId = input.entryOrderId;
  const base = {
    instrument: inst.symbol, expiry, kind: leg.kind, option_type: leg.optionType ?? null, strike: leg.strike ?? null, lots: leg.lots, lot_size: inst.lotSize,
    stop_loss_price: sl, target_price: target, time_in_force: 'DAY' as const, locked_amount: 0, trading_day: sessionDayFor(nowMs, inst),
    cancelled_at: null, cancel_reason: null, bracket_group_id: groupId, position_id: input.positionId, created_at: iso(nowMs), metadata: {},
  };
  const exitSide: Side = leg.side === 'buy' ? 'sell' : 'buy';
  book.add({ ...base, id: groupId, side: leg.side, order_category: 'bracket_entry', limit_price: null, status: 'filled', executed_price: price, executed_at: iso(nowMs), parent_order_id: null });
  book.add({ ...base, id: crypto.randomUUID(), side: exitSide, order_category: 'stop_loss', limit_price: sl, status: 'open', executed_price: null, executed_at: null, parent_order_id: groupId });
  book.add({ ...base, id: crypto.randomUUID(), side: exitSide, order_category: 'target', limit_price: target, status: 'open', executed_price: null, executed_at: null, parent_order_id: groupId });
  book.events.push({ orderId: groupId, type: 'filled', category: 'bracket_entry', label: contractLabel(base), price });
  return book.result();
}

/** Updates both levels of an open bracket after validating them against the current premium. */
export function modifyBracket(account: FnoAccount, orders: FnoOrder[], groupId: string, stopLoss: number, target: number, ctx: BookContext): BookResult {
  const book = new Book(account, orders);
  const legs = book.orders.filter(o => o.bracket_group_id === groupId);
  const exits = legs.filter(o => isActive(o) && (o.order_category === 'stop_loss' || o.order_category === 'target'));
  if (!exits.length) throw new Error('This bracket has no open stop-loss or target.');
  const position = book.account.positions.find(p => p.id === exits[0].position_id);
  const inst = findInstrument(exits[0].instrument);
  const market = inst ? ctx.market(inst.symbol) : null;
  if (!position || !inst) throw new Error('Bracket position is no longer open.');
  if (!market || !hasContractPrice(position.legs[0], position.expiry, market)) throw new Error('Underlying price is unavailable; levels not changed.');
  const sl = roundToTick(stopLoss, inst.tickSize), tgt = roundToTick(target, inst.tickSize);
  const price = priceLeg(position.legs[0], inst, position.expiry, market);
  const invalid = validateBracketLevels(position.legs[0].side, price, sl, tgt);
  if (invalid) throw new Error(invalid);
  for (const o of legs) book.update(o.id, { stop_loss_price: sl, target_price: tgt, ...(o.order_category === 'stop_loss' && isActive(o) ? { limit_price: sl } : {}), ...(o.order_category === 'target' && isActive(o) ? { limit_price: tgt } : {}) });
  return book.result();
}

export function cancelOrder(account: FnoAccount, orders: FnoOrder[], orderId: string, nowMs: number): BookResult {
  const book = new Book(account, orders);
  const o = book.orders.find(x => x.id === orderId);
  if (!o) throw new Error('Order not found.');
  if (!isActive(o)) throw new Error('Only pending or open orders can be cancelled.');
  book.cancel(o, 'user', nowMs);
  return book.result();
}

/** After a manual square-off or settlement: cancels the position's bracket exits and records the trade. */
export function afterPositionsClosed(account: FnoAccount, orders: FnoOrder[], closed: ClosedFnoPosition[], nowMs: number, settleSpots: Record<string, number> = {}): BookResult {
  const book = new Book(account, orders);
  cancelOrphanExits(book, nowMs);
  for (const c of closed) book.trades.push(tradeRow(c, settleSpots[c.id] ?? null));
  return book.result();
}

import type { ReplayAction, ReplayBar, ReplayCapabilities, ReplayContract, ReplayDataset, ReplayLedger, ReplayOrder, ReplayPosition } from './types.ts';

export const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
export const REPLAY_SPEEDS = [0.5, 1, 2, 4, 8, 12];
export const REPLAY_TIMEFRAMES = [60, 180, 300, 900, 1800, 3600, 86400];

export function replayCapabilities(plan: string | null, expiresAt: string | null, now: number): ReplayCapabilities {
  const active = expiresAt !== null && Number.isFinite(Date.parse(expiresAt)) && Date.parse(expiresAt) > now;
  const advanced = active && (plan === 'trader' || plan === 'pro');
  return { maxSpeed: advanced ? 12 : 1, plan: active ? (plan ?? 'starter') : 'starter', advanced };
}

export function assertReplaySpeed(speed: number, capabilities: ReplayCapabilities) {
  if (!REPLAY_SPEEDS.includes(speed) || speed > capabilities.maxSpeed) throw new Error('Your plan does not include this playback speed.');
}

export function validateDataset(dataset: ReplayDataset): ReplayDataset {
  if (dataset.version !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(dataset.date) || !dataset.source || !dataset.permission || !dataset.validatedAt) throw new Error('Dataset provenance is incomplete.');
  if (!Number.isInteger(dataset.intervalSeconds) || dataset.intervalSeconds < 60 || !dataset.contracts.length || dataset.contracts.length > 100) throw new Error('Unsupported dataset resolution or size.');
  if (!Number.isFinite(dataset.execution.feePerOrder) || dataset.execution.feePerOrder < 0 || !Number.isFinite(dataset.execution.slippageBps) || dataset.execution.slippageBps < 0 || dataset.execution.slippageBps > 1000) throw new Error('Invalid execution assumptions.');
  if (dataset.execution.collateral !== 'full_notional' && dataset.execution.collateral !== 'margin') throw new Error('Unsupported collateral mode.');
  if (dataset.execution.collateral === 'margin') {
    const m = dataset.execution.marginPct;
    if (!Number.isFinite(m) || Number(m) <= 0 || Number(m) > 1) throw new Error('Margin collateral requires a marginPct in (0, 1].');
  }
  const ids = new Set<string>();
  for (const contract of dataset.contracts) {
    if (ids.has(contract.id)) throw new Error('Duplicate contract.');
    ids.add(contract.id);
    if (!Number.isInteger(contract.lotSize) || contract.lotSize <= 0 || !(contract.multiplier > 0) || !(contract.tickSize > 0) || contract.expiry < dataset.date) throw new Error('Invalid contract specifications.');
    if (contract.kind === 'options' && (!(Number(contract.strike) > 0) || !['CE', 'PE'].includes(contract.optionType ?? ''))) throw new Error('Invalid option identity.');
    validateBars(contract.bars, dataset);
  }
  validateBars(dataset.underlyingReference, dataset);
  return dataset;
}

function validateBars(bars: ReplayBar[], dataset: ReplayDataset) {
  if (!bars.length || bars.length > 25000) throw new Error('Missing candles or dataset too large.');
  let previous = 0;
  for (const bar of bars) {
    const values = [bar.time, bar.open, bar.high, bar.low, bar.close];
    const date = new Date((bar.time - dataset.intervalSeconds) * 1000 + 19800000).toISOString().slice(0, 10);
    const minute = Math.floor(((bar.time * 1000 + 19800000) % 86400000) / 60000);
    if (!values.every(Number.isFinite) || !Number.isInteger(bar.time) || bar.time <= previous || bar.low <= 0 || bar.high < Math.max(bar.open, bar.close, bar.low) || bar.low > Math.min(bar.open, bar.close, bar.high) || date !== dataset.date || minute < 555 || minute > 930 || (bar.volume !== undefined && (!Number.isFinite(bar.volume) || bar.volume < 0))) throw new Error('Invalid, unordered or out-of-session candles.');
    previous = bar.time;
  }
}

export function replayTimeline(dataset: ReplayDataset): number[] {
  return dataset.underlyingReference.map(bar => bar.time);
}

const barsByTime = new WeakMap<ReplayBar[], Map<number, ReplayBar>>();
/** Source bars are timestamped at completion. Missing/stale contract bars never fill. */
export function exactReplayBar(contract: ReplayContract, timestamp: number): ReplayBar | undefined {
  let map = barsByTime.get(contract.bars);
  if (!map) { map = new Map(contract.bars.map(bar => [bar.time, bar])); barsByTime.set(contract.bars, map); }
  return map.get(timestamp);
}

export function visibleReplayBars(contract: ReplayContract, timestamp: number, timeframe: number, intervalSeconds: number): ReplayBar[] {
  if (timeframe < intervalSeconds || timeframe % intervalSeconds !== 0) throw new Error('Timeframe is not supported by this dataset.');
  const bars = contract.bars.filter(bar => bar.time <= timestamp);
  if (timeframe === intervalSeconds) return bars;
  const output: ReplayBar[] = [];
  for (const bar of bars) {
    const start = bar.time - intervalSeconds;
    const sessionStart = Math.floor((start + 19800) / 86400) * 86400 - 19800 + 33300;
    const bucket = sessionStart + Math.floor((start - sessionStart) / timeframe) * timeframe;
    const last = output[output.length - 1];
    if (!last || last.time !== bucket) output.push({ ...bar, time: bucket });
    else { last.high = Math.max(last.high, bar.high); last.low = Math.min(last.low, bar.low); last.close = bar.close; if (last.volume !== undefined && bar.volume !== undefined) last.volume += bar.volume; else delete last.volume; }
  }
  return output;
}

export function createReplayLedger(cash: number): ReplayLedger {
  if (!Number.isFinite(cash) || cash <= 0) throw new Error('Practice capital is unavailable.');
  return { cash: roundMoney(cash), positions: [], trades: [], actions: [] };
}

function executionPrice(price: number, side: 'buy' | 'sell', dataset: ReplayDataset, tick: number) {
  return roundMoney(Math.round(price * (1 + (side === 'buy' ? 1 : -1) * dataset.execution.slippageBps / 10000) / tick) * tick);
}

export function applyReplayAction(ledger: ReplayLedger, action: ReplayAction, dataset: ReplayDataset): ReplayLedger {
  if (ledger.actions.some(existing => existing.id === action.id)) return ledger;
  if (ledger.actions.length >= 500) throw new Error('This session has reached its 500-action limit. Start a new session.');
  const timestamp = replayTimeline(dataset)[action.index];
  const contract = dataset.contracts.find(item => item.id === action.contractId);
  if (!timestamp || !contract) throw new Error('Invalid replay timestamp or contract.');
  const bar = exactReplayBar(contract, timestamp);
  if (!bar) throw new Error('No contract candle exists at this timestamp.');
  const next: ReplayLedger = { ...ledger, positions: [...ledger.positions], trades: [...ledger.trades], actions: [...ledger.actions, action] };
  if (action.type === 'limit') return placeReplayLimit(next, action, contract, bar, dataset);
  if (action.type === 'cancel') return { ...next, orders: (ledger.orders ?? []).filter(o => o.id !== action.positionId) };
  if (action.type === 'protect') return protectReplayPosition(next, action, contract, bar);
  const fee = roundMoney(dataset.execution.feePerOrder);
  if (action.type === 'open') {
    if (!action.side || !Number.isInteger(action.lots) || (action.lots ?? 0) < 1 || (action.lots ?? 0) > 100) throw new Error('Quantity must be 1–100 whole lots.');
    const lots = Number(action.lots);
    const quantity = lots * contract.lotSize;
    const entry = executionPrice(bar.close, action.side, dataset, contract.tickSize);
    if (action.match) return matchReplayOrder(next, action, contract, lots, entry, fee, timestamp, dataset);
    const notional = entry * quantity * contract.multiplier;
    const collateral = roundMoney(
      dataset.execution.collateral === 'margin'
        ? notional * (dataset.execution.marginPct ?? 0.12)
        : notional,
    );
    if (ledger.cash < collateral + fee) {
      const mode = dataset.execution.collateral === 'margin' ? 'margin' : 'full-notional';
      throw new Error(`Insufficient virtual funds for ${mode} collateral and entry fee.`);
    }
    next.cash = roundMoney(ledger.cash - collateral - fee);
    next.positions.push({ id: action.id, contractId: contract.id, symbol: contract.symbol, side: action.side, lots, quantity, multiplier: contract.multiplier, entry, entryTime: timestamp, entryFee: fee, collateral });
  } else {
    const position = ledger.positions.find(item => item.id === action.positionId && item.contractId === action.contractId);
    if (!position) throw new Error('Open position not found.');
    if (timestamp < position.entryTime) throw new Error('A position cannot close before its entry.');
    const exit = executionPrice(bar.close, position.side === 'buy' ? 'sell' : 'buy', dataset, contract.tickSize);
    const grossPnl = roundMoney((exit - position.entry) * (position.side === 'buy' ? 1 : -1) * position.quantity * position.multiplier);
    const cash = roundMoney(ledger.cash + position.collateral + grossPnl - fee);
    if (cash < 0) throw new Error('This close would exceed the available virtual capital.');
    next.cash = cash;
    next.positions = ledger.positions.filter(item => item.id !== position.id);
    next.trades.push({ ...position, exit, exitTime: timestamp, exitFee: fee, grossPnl, netPnl: roundMoney(grossPnl - position.entryFee - fee) });
  }
  return next;
}

/** One net side per contract, as in live practice: opposite lots close first (oldest first), the rest
 *  opens a position or joins the one held at the average price. The order pays one fee in total. */
function matchReplayOrder(next: ReplayLedger, action: ReplayAction, contract: ReplayContract, lots: number, price: number, fee: number, timestamp: number, dataset: ReplayDataset): ReplayLedger {
  const side = action.side!;
  let left = lots, feeLeft = fee;
  for (const held of next.positions.filter(p => p.contractId === contract.id && p.side !== side)) {
    if (!left) break;
    const take = Math.min(left, held.lots), share = take / held.lots, whole = take === held.lots;
    const exitFee = take === left ? feeLeft : roundMoney(fee * take / lots);
    const entryFee = whole ? held.entryFee : roundMoney(held.entryFee * share);
    const collateral = whole ? held.collateral : roundMoney(held.collateral * share);
    const quantity = take * contract.lotSize;
    const grossPnl = roundMoney((price - held.entry) * (held.side === 'buy' ? 1 : -1) * quantity * held.multiplier);
    next.cash = roundMoney(next.cash + collateral + grossPnl - exitFee);
    next.positions = next.positions.flatMap(p => p.id !== held.id ? [p] : whole ? [] : [{ ...p, lots: p.lots - take, quantity: p.quantity - quantity, entryFee: roundMoney(p.entryFee - entryFee), collateral: roundMoney(p.collateral - collateral) }]);
    next.trades.push({ ...held, id: whole ? held.id : `${held.id}:${action.id}`, lots: take, quantity, entryFee, collateral, exit: price, exitTime: timestamp, exitFee, grossPnl, netPnl: roundMoney(grossPnl - entryFee - exitFee) });
    left -= take; feeLeft = roundMoney(feeLeft - exitFee);
  }
  if (next.cash < 0) throw new Error('This close would exceed the available virtual capital.');
  if (!left) return next;
  const quantity = left * contract.lotSize;
  const notional = price * quantity * contract.multiplier;
  const collateral = roundMoney(dataset.execution.collateral === 'margin' ? notional * (dataset.execution.marginPct ?? 0.12) : notional);
  if (next.cash < collateral + feeLeft) throw new Error(`Insufficient virtual funds for ${dataset.execution.collateral === 'margin' ? 'margin' : 'full-notional'} collateral and entry fee.`);
  next.cash = roundMoney(next.cash - collateral - feeLeft);
  const same = next.positions.find(p => p.contractId === contract.id && p.side === side);
  // Levels belong to the whole holding, so lots that join it are protected too.
  if (same) next.positions = next.positions.map(p => p.id !== same.id ? p : { ...p, lots: p.lots + left, quantity: p.quantity + quantity, entry: (p.entry * p.quantity + price * quantity) / (p.quantity + quantity), entryFee: roundMoney(p.entryFee + feeLeft), collateral: roundMoney(p.collateral + collateral) });
  else next.positions.push({ id: action.id, contractId: contract.id, symbol: contract.symbol, side, lots: left, quantity, multiplier: contract.multiplier, entry: price, entryTime: timestamp, entryFee: feeLeft, collateral });
  return next;
}

const validLots = (lots: number | undefined) => Number.isInteger(lots) && (lots ?? 0) >= 1 && (lots ?? 0) <= 100;
const onTick = (price: number, tick: number) => roundMoney(Math.round(price / tick) * tick);

/** A limit that the current price already meets fills at once, at that price. Otherwise it waits. */
function placeReplayLimit(next: ReplayLedger, action: ReplayAction, contract: ReplayContract, bar: ReplayBar, dataset: ReplayDataset): ReplayLedger {
  if (!action.side || !validLots(action.lots)) throw new Error('Quantity must be 1–100 whole lots.');
  if (!Number.isFinite(action.price) || !(Number(action.price) > 0)) throw new Error('Enter a limit price.');
  const price = onTick(Number(action.price), contract.tickSize);
  const order: ReplayOrder = { id: action.id, contractId: contract.id, symbol: contract.symbol, side: action.side, lots: Number(action.lots), price, index: action.index, time: bar.time };
  if (action.side === 'buy' ? bar.close <= price : bar.close >= price) return fillReplayOrder(next, order, contract, onTick(bar.close, contract.tickSize), bar.time, dataset);
  return { ...next, orders: [...(next.orders ?? []), order] };
}

function fillReplayOrder(ledger: ReplayLedger, order: ReplayOrder, contract: ReplayContract, price: number, time: number, dataset: ReplayDataset): ReplayLedger {
  const copy = { ...ledger, positions: [...ledger.positions], trades: [...ledger.trades] };
  return matchReplayOrder(copy, { id: order.id, index: order.index, type: 'open', contractId: order.contractId, side: order.side, lots: order.lots }, contract, order.lots, price, roundMoney(dataset.execution.feePerOrder), time, dataset);
}

function protectReplayPosition(next: ReplayLedger, action: ReplayAction, contract: ReplayContract, bar: ReplayBar): ReplayLedger {
  const held = next.positions.filter(p => p.contractId === contract.id);
  if (!held.length) throw new Error('Open position not found.');
  const buy = held[0].side === 'buy';
  const level = (value: number | undefined) => (value === undefined ? undefined : onTick(value, contract.tickSize));
  const stop = level(action.stop), target = level(action.target);
  if ([stop, target].some(v => v !== undefined && !(v > 0))) throw new Error('Enter a price above zero.');
  if (stop !== undefined && (buy ? stop >= bar.close : stop <= bar.close)) throw new Error(`The stop-loss must be ${buy ? 'below' : 'above'} the current price.`);
  if (target !== undefined && (buy ? target <= bar.close : target >= bar.close)) throw new Error(`The target must be ${buy ? 'above' : 'below'} the current price.`);
  return { ...next, positions: next.positions.map(p => (p.contractId === contract.id ? { ...p, stop, target } : p)) };
}

/** What one candle does to waiting orders and levels. A candle that opens past a price fills at its open.
 *  When a candle reaches both levels of a position, the stop-loss counts: which came first is not known. */
export function settleReplayBar(ledger: ReplayLedger, index: number, timestamp: number, dataset: ReplayDataset): ReplayLedger {
  let next = ledger;
  const fee = roundMoney(dataset.execution.feePerOrder);
  for (const p of ledger.positions) {
    if (p.stop === undefined && p.target === undefined) continue;
    const contract = dataset.contracts.find(c => c.id === p.contractId);
    const bar = contract && exactReplayBar(contract, timestamp);
    if (!contract || !bar || p.entryTime >= timestamp) continue;
    const buy = p.side === 'buy';
    const stopped = p.stop !== undefined && (buy ? bar.low <= p.stop : bar.high >= p.stop);
    const reached = p.target !== undefined && (buy ? bar.high >= p.target : bar.low <= p.target);
    if (!stopped && !reached) continue;
    const exit = stopped ? (buy ? Math.min(p.stop!, bar.open) : Math.max(p.stop!, bar.open)) : (buy ? Math.max(p.target!, bar.open) : Math.min(p.target!, bar.open));
    const grossPnl = roundMoney((exit - p.entry) * (buy ? 1 : -1) * p.quantity * p.multiplier);
    const { stop: _stop, target: _target, ...position } = p;
    next = {
      ...next, cash: Math.max(0, roundMoney(next.cash + p.collateral + grossPnl - fee)), positions: next.positions.filter(x => x.id !== p.id),
      trades: [...next.trades, { ...position, exit, exitTime: timestamp, exitFee: fee, grossPnl, netPnl: roundMoney(grossPnl - p.entryFee - fee), reason: stopped ? 'stop' : 'target' }],
    };
  }
  for (const order of ledger.orders ?? []) {
    if (order.index >= index) continue;
    const contract = dataset.contracts.find(c => c.id === order.contractId);
    const bar = contract && exactReplayBar(contract, timestamp);
    if (!contract || !bar || (order.side === 'buy' ? bar.low > order.price : bar.high < order.price)) continue;
    next = { ...next, orders: (next.orders ?? []).filter(o => o.id !== order.id) };
    const price = order.side === 'buy' ? Math.min(order.price, bar.open) : Math.max(order.price, bar.open);
    // Without enough cash the order ends unfilled, as it would at a broker.
    try { next = fillReplayOrder(next, order, contract, price, timestamp, dataset); } catch { /* order removed above */ }
  }
  return next;
}

/** The account at a candle: only from the actions and the candles up to it, so going back and forward
 *  always gives the same result. */
export function rebuildReplayLedger(initialCash: number, actions: ReplayAction[], dataset: ReplayDataset, cursor: number): ReplayLedger {
  const due = actions.filter(action => action.index <= cursor);
  let ledger = createReplayLedger(initialCash);
  // Plain sessions have nothing waiting, so their candles need no visit.
  if (!due.some(a => a.type === 'limit' || a.type === 'protect')) return due.reduce((state, action) => applyReplayAction(state, action, dataset), ledger);
  const timeline = replayTimeline(dataset);
  let reached = due[0].index;
  const settleTo = (index: number) => {
    for (; reached < index; reached += 1) if (ledger.orders?.length || ledger.positions.some(p => p.stop !== undefined || p.target !== undefined)) ledger = settleReplayBar(ledger, reached + 1, timeline[reached + 1], dataset);
  };
  for (const action of due) { settleTo(action.index); ledger = applyReplayAction(ledger, action, dataset); }
  settleTo(Math.min(cursor, timeline.length - 1));
  return ledger;
}

export function replayUnrealized(position: ReplayPosition, dataset: ReplayDataset, timestamp: number): number | null {
  const contract = dataset.contracts.find(item => item.id === position.contractId);
  const bar = contract ? exactReplayBar(contract, timestamp) : undefined;
  if (!contract || !bar) return null;
  const exit = executionPrice(bar.close, position.side === 'buy' ? 'sell' : 'buy', dataset, contract.tickSize);
  return roundMoney((exit - position.entry) * (position.side === 'buy' ? 1 : -1) * position.quantity * position.multiplier - position.entryFee - dataset.execution.feePerOrder);
}

export function replayStatistics(ledger: ReplayLedger) {
  const wins = ledger.trades.filter(trade => trade.netPnl > 0).length;
  const losses = ledger.trades.filter(trade => trade.netPnl < 0).length;
  return { realized: roundMoney(ledger.trades.reduce((sum, trade) => sum + trade.netPnl, 0)), completed: ledger.trades.length, wins, losses, winRate: ledger.trades.length ? wins / ledger.trades.length * 100 : 0, averageHoldingSeconds: ledger.trades.length ? ledger.trades.reduce((sum, trade) => sum + trade.exitTime - trade.entryTime, 0) / ledger.trades.length : 0 };
}

/** A single cancellable clock; no market provider dependency or database writes. */
export class ReplayClock {
  private timer: ReturnType<typeof setInterval> | null = null;
  index: number;
  constructor(private timeline: number[], start: number, private onAdvance: (index: number) => void) { this.index = this.clamp(start); }
  /** Valid zero-based candle index [0, N-1]; 0 for an empty timeline. Navigation clamps instead of throwing. */
  private clamp(index: number) { const n = this.timeline.length; if (n === 0) return 0; const i = Math.trunc(Number(index)); return Number.isFinite(i) ? Math.max(0, Math.min(i, n - 1)) : 0; }
  get playing() { return this.timer !== null; }
  play(speed: number) {
    this.pause();
    this.timer = setInterval(() => {
      if (this.index >= this.timeline.length - 1) { this.pause(); return; }
      this.index += 1; this.onAdvance(this.index);
      if (this.index >= this.timeline.length - 1) this.pause();
    }, 1000 / speed);
  }
  pause() { if (this.timer !== null) clearInterval(this.timer); this.timer = null; }
  seek(index: number) {
    this.pause();
    if (this.timeline.length === 0) return;
    const clamped = this.clamp(index);
    this.index = clamped; this.onAdvance(clamped);
  }
  dispose() { this.pause(); }
}
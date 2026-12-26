import { describe, expect, it } from 'vitest';
import { appendLocalReplayAction, readLocalReplay, writeLocalReplay } from '@/lib/replay/local';
import { rebuildReplayLedger } from '../../supabase/functions/_shared/replay/engine';
import { sampleReplayDataset } from '../../supabase/functions/_shared/replay/fixtures';
import type { ReplayAction, ReplayDataset } from '../../supabase/functions/_shared/replay/types';

const base = sampleReplayDataset('2026-10-29');
const CASH = 100_000_000;
/** The sample day with known candles after index 20: [open, high, low, close] in points around 25000. */
function day(path: [number, number, number, number][]): ReplayDataset {
  const flat = 25000;
  const future = base.contracts[0];
  const bars = future.bars.map((b, i) => {
    const [open, high, low, close] = i > 20 && path[i - 21] ? path[i - 21].map(p => flat + p) : [flat, flat, flat, flat];
    return { ...b, open, high, low, close };
  });
  return { ...base, contracts: [{ ...future, tickSize: 0.05, bars }], execution: { feePerOrder: 20, slippageBps: 0, collateral: 'margin', marginPct: 0.12 } };
}
const id = () => crypto.randomUUID();
const contractId = base.contracts[0].id;
const lot = base.contracts[0].lotSize;
const limit = (index: number, side: 'buy' | 'sell', price: number, lots = 1): ReplayAction => ({ id: id(), type: 'limit', index, contractId, side, lots, price });
const buy = (index: number): ReplayAction => ({ id: id(), type: 'open', index, contractId, side: 'buy', lots: 1, match: true });
const at = (data: ReplayDataset, actions: ReplayAction[], cursor: number) => rebuildReplayLedger(CASH, actions, data, cursor);

describe('replay limit orders', () => {
  const data = day([[0, 5, -10, -5], [-5, 0, -30, -20], [-60, -50, -70, -55]]);
  it('waits until a candle reaches the price and fills at that price', () => {
    const actions = [limit(20, 'buy', 24975)];
    expect(at(data, actions, 21)).toMatchObject({ positions: [], orders: [{ price: 24975 }] });
    expect(at(data, actions, 22)).toMatchObject({ positions: [{ entry: 24975, lots: 1 }], orders: [] });
  });
  it('fills at the open when the candle starts past the price', () => {
    expect(at(data, [limit(20, 'buy', 24960)], 23).positions[0].entry).toBe(24940);
  });
  it('fills at once at the current price when that is already better', () => {
    expect(at(data, [limit(20, 'buy', 25100)], 20).positions[0].entry).toBe(25000);
    expect(at(data, [limit(20, 'sell', 24900)], 20).positions[0]).toMatchObject({ side: 'sell', entry: 25000 });
  });
  it('gives the same account after going back and forward, and a cancelled order never fills', () => {
    const order = limit(20, 'buy', 24975);
    const later = at(data, [order], 23);
    expect(at(data, [order], 21).orders).toHaveLength(1);
    expect(at(data, [order], 23)).toEqual(later);
    expect(at(data, [order, { id: id(), type: 'cancel', index: 21, contractId, positionId: order.id }], 23)).toMatchObject({ positions: [], orders: [], cash: CASH });
  });
  it('closes what is held on the other side first', () => {
    const ledger = at(day([[0, 40, 0, 30]]), [buy(20), limit(20, 'sell', 25020)], 21);
    expect(ledger.positions).toEqual([]);
    expect(ledger.trades).toMatchObject([{ exit: 25020, grossPnl: 20 * lot }]);
  });
  it('refuses a limit without a price', () => {
    expect(() => at(data, [limit(20, 'buy', 0)], 20)).toThrow('limit price');
  });
});

describe('replay stop-loss and target', () => {
  const protect = (index: number, stop?: number, target?: number): ReplayAction => ({ id: id(), type: 'protect', index, contractId, stop, target });
  it('closes at the level and says which one it was', () => {
    const down = at(day([[0, 5, -30, -25]]), [buy(20), protect(20, 24980, 25050)], 21);
    expect(down).toMatchObject({ positions: [], trades: [{ exit: 24980, reason: 'stop', grossPnl: -20 * lot }] });
    const up = at(day([[0, 60, -5, 55]]), [buy(20), protect(20, 24980, 25050)], 21);
    expect(up.trades).toMatchObject([{ exit: 25050, reason: 'target' }]);
  });
  it('a gap fills at the open, and a candle that reaches both counts as the stop-loss', () => {
    expect(at(day([[-100, -90, -120, -110]]), [buy(20), protect(20, 24980)], 21).trades[0]).toMatchObject({ exit: 24900, reason: 'stop' });
    expect(at(day([[0, 80, -80, 0]]), [buy(20), protect(20, 24980, 25050)], 21).trades[0].reason).toBe('stop');
  });
  it('can be removed, and must be on the right side of the price', () => {
    expect(at(day([[0, 5, -30, -25]]), [buy(20), protect(20, 24980), protect(20)], 21).positions).toHaveLength(1);
    expect(() => at(day([]), [buy(20), protect(20, 25010)], 20)).toThrow('below the current price');
    expect(() => at(day([]), [buy(20), protect(20, undefined, 24990)], 20)).toThrow('above the current price');
    expect(() => at(day([]), [protect(20, 24980)], 20)).toThrow('not found');
  });
  it('cash is whole again after a protected round trip: only the result and two fees are missing', () => {
    const ledger = at(day([[0, 60, -5, 55]]), [buy(20), protect(20, undefined, 25050)], 21);
    expect(ledger.cash).toBe(CASH + 50 * lot - 40);
  });
});

it('waiting orders, levels and the note survive on the device', () => {
  localStorage.clear();
  const data = day([]);
  const order = limit(20, 'buy', 24900);
  const actions = appendLocalReplayAction(CASH, [], data, 20, order);
  writeLocalReplay('u', data.id, { v: 1, actions, cursor: 20, speed: 1, timeframe: 60, contractId, initialCash: CASH, sessionId: id(), note: 'Waited for the dip' });
  expect(readLocalReplay('u', data)).toMatchObject({ actions: [order], note: 'Waited for the dip' });
});

// The last traded price after the close.
//
// Some time after the session the source stops sending the last trade and sends the exchange's closing
// price instead: an average of the last half hour. On 24 December 2026 that was 108.90 for a NIFTY put
// that last traded at 121.15. NSE's own pages and every chart show the last trade, so our screens do too.
// It is the close of the contract's last one-minute candle.
import { isFnoMarketOpen, istDate, sessionCloseMs } from '../options/instruments.ts';
import type { SourceAdapter } from './adapter.ts';
import type { Contract, Snapshot } from './model.ts';

/** Strikes on each side of the money that are looked up. Further out hardly anything trades. */
const STRIKES_EACH_SIDE = 15;
const PARALLEL = 12;
/** A slow source must not hold up the screen: what is missing by then keeps the closing price. */
const PATIENCE_MS = 3_000;
/** The last minute of the day can still change for a moment. */
const SETTLED_AFTER_MS = 5 * 60_000;

export type BarClose = (symbol: string, contractId: string, tradedAt: number) => Promise<number | null>;
/** Keeps a finished day, so that the source is asked once and not by every server instance. */
export interface LastTradeStore {
  read(key: string): Promise<Record<string, number> | null>;
  write(key: string, prices: Record<string, number>): Promise<void>;
}

/** The price fields of a contract whose last trade was at `ltp`. */
export function tradedAt(ltp: number, previousClose: number | null) {
  const change = previousClose ? Number((ltp - previousClose).toFixed(2)) : null;
  return { ltp, change, changePercent: change === null ? null : Number((change / previousClose! * 100).toFixed(4)) };
}

/** The contracts worth a look-up: every future, and the options around the money. */
export function contractsToLookUp(snapshot: Snapshot): Contract[] {
  const traded = snapshot.contracts.filter(row => row.ltp !== null && row.lastTradeAt);
  if (snapshot.kind === 'futures') return traded;
  const spot = snapshot.underlying.lastPrice;
  if (!spot) return [];
  const strikes = [...new Set(snapshot.contracts.map(row => row.strike ?? 0))].sort((a, b) => Math.abs(a - spot) - Math.abs(b - spot));
  const near = new Set(strikes.slice(0, STRIKES_EACH_SIDE * 2 + 1));
  return traded.filter(row => near.has(row.strike ?? 0));
}

export function withLastTrades(adapter: SourceAdapter, barClose: BarClose, store: LastTradeStore | null, now: () => number = Date.now): SourceAdapter {
  const memory = new Map<string, Record<string, number>>();

  async function lastTrades(key: string, symbol: string, wanted: Contract[], settled: boolean): Promise<Record<string, number>> {
    const kept = memory.get(key) ?? (settled && store ? await store.read(key).catch(() => null) : null);
    if (kept) { memory.set(key, kept); return kept; }
    const prices: Record<string, number> = {};
    const queue = [...wanted];
    let failed = false;
    const worker = async () => {
      for (let row = queue.shift(); row; row = queue.shift()) {
        const close = await barClose(symbol, row.id, Date.parse(row.lastTradeAt!)).catch(() => { failed = true; return null; });
        if (close !== null && close > 0) prices[row.id] = close;
      }
    };
    const all = Promise.all(Array.from({ length: PARALLEL }, worker)).then(() => {
      if (!settled || failed) return;
      if (memory.size >= 200) memory.delete(memory.keys().next().value ?? '');
      memory.set(key, prices);
      return store?.write(key, prices).catch(() => {});
    });
    await Promise.race([all, new Promise(resolve => setTimeout(resolve, PATIENCE_MS))]);
    return prices;
  }

  return {
    ...adapter,
    async fetch(instrument, kind, ingestedAt, expiry) {
      const snapshot = await adapter.fetch(instrument, kind, ingestedAt, expiry);
      const at = now();
      if (instrument.category === 'commodity' || isFnoMarketOpen(at)) return snapshot;
      const wanted = contractsToLookUp(snapshot);
      if (!wanted.length) return snapshot;
      const lastTrade = Math.max(...wanted.map(row => Date.parse(row.lastTradeAt!)));
      const day = istDate(lastTrade);
      const month = kind === 'options' ? wanted[0].expiry : 'all';
      const prices = await lastTrades(`fno-last-trades:${instrument.symbol}:${kind}:${month}:${day}`, instrument.symbol, wanted, at > sessionCloseMs(undefined, day) + SETTLED_AFTER_MS);
      return { ...snapshot, contracts: snapshot.contracts.map(row => (prices[row.id] ? { ...row, ...tradedAt(prices[row.id], row.previousClose) } : row)) };
    },
  };
}

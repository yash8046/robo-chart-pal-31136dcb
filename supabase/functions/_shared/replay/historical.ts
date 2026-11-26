// Builds replay datasets from completed underlying candles. Stored datasets hold only the
// underlying's real intraday bars plus prior-session volatility inputs; futures and option
// bars are derived here with the same Black-Scholes module and live contract specs that
// live F&O practice uses, so the edge function (fills) and the app (chart/chain) compute
// identical prices and replay lot sizes always equal fno_instrument_specs.
import { futurePrice, optionPremium, type MarketInputs } from '../options/chain.ts';
import { instrumentForExpiry, listExpiries, type FnoInstrument } from '../options/instruments.ts';
import { validateDataset } from './engine.ts';
import type { ReplayBar, ReplayContract, ReplayDataset, ReplayMarketMeta } from './types.ts';

export const REPLAY_PAYLOAD_FORMAT = 'underlying-v1';
/** Bars revealed before the tradeable cursor when a day opens, so the chart has context. */
export const REPLAY_WARMUP_BARS = 30;
export const MAX_REPLAY_STRIKES = 24;
const OPTION_EXPIRIES = 2;
const FUTURE_EXPIRIES = 2;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface ReplayUnderlyingPayload {
  format: typeof REPLAY_PAYLOAD_FORMAT;
  id: string;
  symbol: string;
  date: string;
  intervalSeconds: number;
  /** Completed underlying bars, timestamped at bar completion (seconds). */
  bars: ReplayBar[];
  prevClose: number | null;
  iv: number;
  ivSource: ReplayMarketMeta['ivSource'];
  ivAsOf: string | null;
  optionTick?: number;
  futureTick?: number;
  synthetic: boolean;
  source: string;
  permission: string;
  validatedAt: string;
  missingIntervals?: string[];
}

export const HISTORICAL_ID_PREFIX = 'hist-v1-';
export const historicalDatasetId = (symbol: string, date: string) => `${HISTORICAL_ID_PREFIX}${symbol}-${date}`;
export const SAMPLE_ID_PREFIX = 'sample-v2-';
export const sampleDatasetId = (symbol: string, date: string) => `${SAMPLE_ID_PREFIX}${symbol}-${date}`;

/** Parses real (`hist-v1-…`) and synthetic (`sample-v2-…`) dataset ids. */
export function parseReplayDatasetId(id: string): { kind: 'historical' | 'sample'; symbol: string; date: string } | null {
  const match = /^(hist-v1|sample-v2)-([A-Z0-9&_-]{1,20})-(\d{4}-\d{2}-\d{2})$/.exec(id);
  if (!match) return null;
  return { kind: match[1] === 'hist-v1' ? 'historical' : 'sample', symbol: match[2], date: match[3] };
}

export function fmtReplayExpiry(expiry: string): string {
  const [, m, d] = expiry.split('-');
  return `${d} ${MONTHS[Number(m) - 1] ?? m}`;
}

/** Option and futures expiries listed at that session's open, using the live expiry calendar. */
export function replayExpiries(inst: FnoInstrument, date: string): { options: string[]; futures: string[] } {
  const open = Date.parse(`${date}T09:15:00+05:30`);
  return {
    options: listExpiries(inst, open).slice(0, OPTION_EXPIRIES),
    futures: listExpiries({ ...inst, expiry: { ...inst.expiry, weekly: false } }, open).slice(0, FUTURE_EXPIRIES),
  };
}

/** Strikes covering the day's traded range (±3 steps), capped around the opening ATM. */
export function replayStrikes(bars: ReplayBar[], step: number): number[] {
  const low = Math.min(...bars.map(b => b.low));
  const high = Math.max(...bars.map(b => b.high));
  let from = Math.floor(low / step) - 3;
  let to = Math.ceil(high / step) + 3;
  if (to - from + 1 > MAX_REPLAY_STRIKES) {
    const atm = Math.round(bars[0].open / step);
    from = atm - MAX_REPLAY_STRIKES / 2 + 1;
    to = atm + MAX_REPLAY_STRIKES / 2;
  }
  const out: number[] = [];
  for (let i = Math.max(1, from); i <= to; i++) out.push(Number((i * step).toFixed(4)));
  return out;
}

export function replayMarket(meta: ReplayMarketMeta, spot: number, timeSeconds: number): MarketInputs {
  return { spot, prevClose: meta.prevClose, iv: meta.iv, nowMs: timeSeconds * 1000, optionTick: meta.optionTick, futureTick: meta.futureTick };
}

/** Derived contract bar: price is monotonic in spot (rising for calls/futures, falling for puts).
 * Volume is carried over from the underlying so the chart's volume histogram has data for
 * derived contracts too — exchange option volumes are unavailable without a licensed feed,
 * and the underlying volume is the proxy ZeroStake's APK exposes in its replay charts. */
function deriveBars(underlying: ReplayBar[], meta: ReplayMarketMeta, rising: boolean, tick: number, price: (market: MarketInputs) => number): ReplayBar[] {
  const at = (spot: number, time: number) => Math.max(tick, price(replayMarket(meta, spot, time)));
  return underlying.map(bar => {
    const open = at(bar.open, bar.time);
    const close = at(bar.close, bar.time);
    const up = at(rising ? bar.high : bar.low, bar.time);
    const down = at(rising ? bar.low : bar.high, bar.time);
    const base = { time: bar.time, open, close, high: Math.max(up, open, close), low: Math.min(down, open, close) };
    return bar.volume !== undefined ? { ...base, volume: bar.volume } : base;
  });
}

/**
 * Expands a stored underlying payload into replay contracts using the given live spec.
 * Lot size, strike step and tick always come from `inst` (instrumentForExpiry); multiplier is 1
 * for Indian index and stock derivatives (contract value = price × lot size).
 */
export function buildReplayDataset(payload: ReplayUnderlyingPayload, inst: FnoInstrument): ReplayDataset {
  if (payload.format !== REPLAY_PAYLOAD_FORMAT || payload.symbol !== inst.symbol) throw new Error('Replay data does not match this instrument.');
  if (!(payload.iv > 0 && payload.iv < 3) || !payload.bars.length) throw new Error('Replay data is incomplete.');
  const optionTick = payload.optionTick ?? inst.tickSize;
  const futureTick = payload.futureTick ?? inst.tickSize;
  const meta: ReplayMarketMeta = { symbol: inst.symbol, prevClose: payload.prevClose, iv: payload.iv, ivSource: payload.ivSource, ivAsOf: payload.ivAsOf, optionTick, futureTick };
  const { options, futures } = replayExpiries(inst, payload.date);
  if (!options.length && !futures.length) throw new Error(`Contract metadata for ${inst.symbol} on ${payload.date} is unavailable.`);
  const contracts: ReplayContract[] = [];
  for (const expiry of futures) {
    const spec = instrumentForExpiry(inst, expiry);
    contracts.push({ id: `${inst.symbol}-FUT-${expiry}`, symbol: `${inst.symbol} ${fmtReplayExpiry(expiry)} FUT`, underlying: inst.symbol, expiry, kind: 'futures', lotSize: spec.lotSize, multiplier: 1, tickSize: futureTick, bars: deriveBars(payload.bars, meta, true, futureTick, market => futurePrice(expiry, market, futureTick)) });
  }
  for (const expiry of options) {
    const spec = instrumentForExpiry(inst, expiry);
    for (const strike of replayStrikes(payload.bars, spec.strikeStep)) {
      for (const optionType of ['CE', 'PE'] as const) {
        contracts.push({ id: `${inst.symbol}-${expiry}-${strike}-${optionType}`, symbol: `${inst.symbol} ${fmtReplayExpiry(expiry)} ${strike} ${optionType}`, underlying: inst.symbol, expiry, kind: 'options', strike, optionType, lotSize: spec.lotSize, multiplier: 1, tickSize: optionTick, bars: deriveBars(payload.bars, meta, optionType === 'CE', optionTick, market => optionPremium(optionType, strike, expiry, market, optionTick)) });
      }
    }
  }
  const dataset = validateDataset({
    id: payload.id, version: 1, date: payload.date, source: payload.source, synthetic: payload.synthetic, permission: payload.permission,
    intervalSeconds: payload.intervalSeconds, validatedAt: payload.validatedAt, contracts, underlyingReference: payload.bars,
    // Margin collateral at 12% matches the live F&O ledger default (fno/settings:
    // DEFAULT_FNO_SETTINGS.marginPct) and the ZeroStake pro replay flow, so a
    // NIFTY lot locks ~₹2 L instead of ₹17 L and ₹10 L starting cash is enough
    // for a handful of concurrent positions.
    missingIntervals: payload.missingIntervals ?? [], execution: { feePerOrder: 20, slippageBps: 0, collateral: 'margin', marginPct: 0.12 }, market: meta,
  });
  assertReplaySpecs(dataset, inst);
  return dataset;
}

/** Every replay contract must carry the live spec for its underlying and expiry. */
export function assertReplaySpecs(dataset: ReplayDataset, inst: FnoInstrument): void {
  for (const contract of dataset.contracts) {
    if (contract.underlying !== inst.symbol) throw new Error(`Replay contract ${contract.id} is not a ${inst.symbol} contract.`);
    const spec = instrumentForExpiry(inst, contract.expiry);
    const tick = contract.kind === 'options' ? dataset.market?.optionTick ?? inst.tickSize : dataset.market?.futureTick ?? inst.tickSize;
    const offGrid = contract.kind === 'options' && Math.abs(Number(contract.strike) / spec.strikeStep - Math.round(Number(contract.strike) / spec.strikeStep)) > 1e-9;
    if (contract.lotSize !== spec.lotSize || contract.multiplier !== 1 || contract.tickSize !== tick || offGrid) {
      throw new Error(`Replay specs for ${contract.symbol} differ from live F&O specs (lot ${spec.lotSize}, step ${spec.strikeStep}). Reload the day.`);
    }
  }
}

/** Index of the first tradeable bar: a warm-up block is revealed before it. */
export function replayStartCursor(timelineLength: number): number {
  return Math.max(0, Math.min(REPLAY_WARMUP_BARS, timelineLength - 1));
}

/** Human label for a replay contract id (current and legacy formats). */
export function replayContractLabel(id: string): string {
  const fut = /^(.+)-FUT-(\d{4}-\d{2}-\d{2})$/.exec(id);
  if (fut) return `${fut[1]} ${fmtReplayExpiry(fut[2])} FUT`;
  const opt = /^(.+)-(\d{4}-\d{2}-\d{2})-([\d.]+)-(CE|PE)$/.exec(id);
  if (opt) return `${opt[1]} ${fmtReplayExpiry(opt[2])} ${opt[3]} ${opt[4]}`;
  const legacy = /^([A-Z0-9&_-]+?)-(\d{4}-\d{2}-\d{2})-(?:(FUT)|([\d.]+)-(CE|PE))-SAMPLE$/.exec(id);
  if (legacy) return `${legacy[1]} ${fmtReplayExpiry(legacy[2])} ${legacy[3] ?? `${legacy[4]} ${legacy[5]}`}`;
  return id;
}

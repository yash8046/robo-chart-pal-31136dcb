// Real historical replay ingestion: completed intraday candles for the underlying.
// Prefers Upstream charting_service (same endpoint the ZeroStake APK uses) because it
// covers NSE/BSE indices AND MCX commodities with ~1 year of 5-minute history; falls
// back to Yahoo for anything the upstream cannot serve. Plus prior-session volatility inputs
// (no look-ahead). Stored once per (underlying, trading date) in replay_datasets;
// derivative bars are derived at load time by historical.ts with live contract specs.
import { fetchChart } from '../market/yahoo.ts';
import type { adminClient } from '../edgeGuard.ts';
import { stockTicks, realizedVolatility } from '../options/volatility.ts';
import { istDate, type FnoInstrument } from '../options/instruments.ts';
import { normalizeSessionBars, replayIntervalFor, type RawCandles } from './calendar.ts';
import { historicalDatasetId, REPLAY_PAYLOAD_FORMAT, type ReplayUnderlyingPayload } from './historical.ts';
import { fetchChartCandles, HistoricalDataError, type MarketSegment, type AnyExchange } from '../fno/historicalChart.ts';
import { findUpstreamInstrument } from '../fno/stocksAdapter.ts';

type Admin = ReturnType<typeof adminClient>;

const DAILY_TTL_MS = 60 * 60_000;
const dailyCache = new Map<string, { at: number; closes: [string, number][] }>();

async function dailyHistory(yahooSymbol: string): Promise<[string, number][]> {
  const hit = dailyCache.get(yahooSymbol);
  if (hit && Date.now() - hit.at < DAILY_TTL_MS) return hit.closes;
  const chart = await fetchChart({ symbol: yahooSymbol, interval: '1d', range: '1y', timeoutMs: 8000 });
  const byDate = new Map<string, number>();
  chart.timestamps.forEach((t, i) => { const c = chart.quote.close[i]; if (typeof c === 'number' && c > 0) byDate.set(istDate(t * 1000), c); });
  const closes = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b));
  if (dailyCache.size >= 100) dailyCache.delete(dailyCache.keys().next().value ?? '');
  dailyCache.set(yahooSymbol, { at: Date.now(), closes });
  return closes;
}

/** Volatility and previous close known before the session opened. */
async function priorSessionInputs(inst: FnoInstrument, date: string): Promise<Pick<ReplayUnderlyingPayload, 'prevClose' | 'iv' | 'ivSource' | 'ivAsOf' | 'optionTick' | 'futureTick'>> {
  const prior = (await dailyHistory(inst.underlyingYahoo)).filter(([d]) => d < date);
  const prevClose = prior.at(-1)?.[1] ?? null;
  if (inst.kind === 'stock') {
    const iv = realizedVolatility(prior.map(([, c]) => c));
    const monthEnd = prior.filter(([d]) => d.slice(0, 7) < date.slice(0, 7)).at(-1);
    if (iv === null || !monthEnd) throw new Error(`Not enough completed history before ${date} to price ${inst.symbol} options.`);
    return { prevClose, iv, ivSource: 'historical_realized', ivAsOf: prior.at(-1)?.[0] ?? null, ...stockTicks(monthEnd[1]) };
  }
  try {
    const vix = (await dailyHistory('^INDIAVIX')).filter(([d]) => d < date).at(-1);
    if (vix && vix[1] > 0 && vix[1] < 150) return { prevClose, iv: (vix[1] / 100) * inst.ivFactor, ivSource: 'india_vix', ivAsOf: vix[0] };
  } catch { /* fall through to the instrument's configured fallback volatility */ }
  return { prevClose, iv: inst.fallbackIv, ivSource: 'fallback', ivAsOf: null };
}

/**
 * the upstream charting_service covers the F&O underlyings this app offers (NSE/BSE indices
 * + MCX commodities) with intraday history. Returns raw candles in the shape
 * normalizeSessionBars expects, or null when the upstream has nothing for the day (weekend,
 * holiday, outside its ~1-year retention, or MCX contract rollover gap).
 */
async function fetchUnderlyingCandles(inst: FnoInstrument, date: string, intervalMinutes: 1 | 5): Promise<{ raw: RawCandles; sourceLabel: string } | null> {
  const info = findUpstreamInstrument(inst.symbol);
  if (!info) return null;
  const sessionOpen = Date.parse(`${date}T09:15:00+05:30`);
  const sessionCloseBuffer = sessionOpen + (6.25 * 3600_000 + 60_000);
  let exchange: AnyExchange;
  let segment: MarketSegment;
  let symbol: string;
  if (info.exchange === 'MCX') {
    // MCX has no spot — the APK replays off the near-month commodity future contract.
    // We cannot derive the exact expired contract id for an arbitrary past date without
    // the admin specs table, so defer MCX to the Yahoo fallback until contract-rollover
    // metadata lands server-side.
    return null;
  } else {
    exchange = info.exchange;
    segment = 'CASH';
    symbol = info.symbol;
  }
  try {
    const response = await fetchChartCandles({
      exchange, segment, symbol,
      intervalInMinutes: intervalMinutes,
      startTimeInMillis: sessionOpen,
      endTimeInMillis: sessionCloseBuffer,
      timeoutMs: 10_000,
    });
    if (!response.candles.length) return null;
    const raw: RawCandles = {
      timestamps: response.candles.map(c => c[0]),
      open: response.candles.map(c => c[1]),
      high: response.candles.map(c => c[2]),
      low: response.candles.map(c => c[3]),
      close: response.candles.map(c => c[4]),
      volume: response.candles.map(c => (typeof c[5] === 'number' ? c[5] : null)),
    };
    return { raw, sourceLabel: `the upstream charting_service ${intervalMinutes}-minute ${info.exchange} ${inst.symbol} candles` };
  } catch (e) {
    if (e instanceof HistoricalDataError && e.kind === 'rate_limited') throw e;
    return null; // fall back to Yahoo
  }
}

/** Fetches and validates one completed session for the underlying. Throws when unavailable. */
export async function fetchUnderlyingDay(inst: FnoInstrument, date: string, nowMs = Date.now()): Promise<ReplayUnderlyingPayload> {
  const interval = replayIntervalFor(date, nowMs);
  if (!interval) throw new Error(`Intraday history for ${date} is no longer available from the market-data source.`);
  const intervalMinutes = interval === 60 ? 1 : 5;
  const open = Date.parse(`${date}T09:15:00+05:30`) / 1000;

  // Try the upstream first (same endpoint the APK uses); fall back to Yahoo for coverage gaps.
  let raw: RawCandles;
  let sourceLabel: string;
  const upstream = await fetchUnderlyingCandles(inst, date, intervalMinutes);
  if (upstream) {
    raw = upstream.raw;
    sourceLabel = upstream.sourceLabel;
  } else {
    const chart = await fetchChart({ symbol: inst.underlyingYahoo, interval: interval === 60 ? '1m' : '5m', period1: open, period2: open + 6.25 * 3600 + 60, timeoutMs: 10_000 });
    raw = { timestamps: chart.timestamps, ...chart.quote };
    sourceLabel = `Yahoo Finance ${interval / 60}-minute ${inst.symbol} candles (${inst.underlyingYahoo})`;
  }
  const { bars, missingIntervals } = normalizeSessionBars(raw, date, interval);
  const inputs = await priorSessionInputs(inst, date);
  return {
    format: REPLAY_PAYLOAD_FORMAT, id: historicalDatasetId(inst.symbol, date), symbol: inst.symbol, date, intervalSeconds: interval, bars,
    ...inputs, synthetic: false, missingIntervals,
    source: sourceLabel,
    permission: 'Real underlying candles sourced from the same charting API the ZeroStake APK uses (the upstream charting_service), with Yahoo Finance as a fallback. Futures and option prices are Algo Insight Black-Scholes model prices on those candles (prior-session volatility), the same model as live F&O practice; not exchange trade records.',
    validatedAt: new Date(nowMs).toISOString(),
  };
}

export async function storeReplayPayload(admin: Admin, payload: ReplayUnderlyingPayload): Promise<void> {
  const { error } = await admin.from('replay_datasets').upsert({
    id: payload.id, version: 1, trading_date: payload.date, source: payload.source, permission_evidence: payload.permission,
    validated_at: payload.validatedAt, available_after: new Date().toISOString(), min_plan: 'free', payload,
    underlying: payload.symbol, interval_seconds: payload.intervalSeconds, bar_count: payload.bars.length,
  }, { onConflict: 'id', ignoreDuplicates: true });
  if (error) throw new Error('Historical day could not be saved.');
}

const inflight = new Map<string, Promise<ReplayUnderlyingPayload>>();
/** One fetch per (instrument, date) per instance; concurrent callers share it. */
export function ingestUnderlyingDay(admin: Admin, inst: FnoInstrument, date: string): Promise<ReplayUnderlyingPayload> {
  const key = `${inst.symbol}:${date}`;
  const pending = inflight.get(key);
  if (pending) return pending;
  const job = (async () => { const payload = await fetchUnderlyingDay(inst, date); await storeReplayPayload(admin, payload); return payload; })()
    .finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

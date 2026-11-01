// Real historical replay ingestion: completed intraday candles for the underlying from the
// app's existing Yahoo market-data path, plus prior-session volatility inputs (no look-ahead).
// Stored once per (underlying, trading date) in replay_datasets; derivative bars are derived
// at load time by historical.ts with live contract specs.
import { fetchChart } from '../market/yahoo.ts';
import type { adminClient } from '../edgeGuard.ts';
import { stockTicks, realizedVolatility } from '../options/volatility.ts';
import { istDate, type FnoInstrument } from '../options/instruments.ts';
import { normalizeSessionBars, replayIntervalFor } from './calendar.ts';
import { historicalDatasetId, REPLAY_PAYLOAD_FORMAT, type ReplayUnderlyingPayload } from './historical.ts';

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

/** Fetches and validates one completed session for the underlying. Throws when unavailable. */
export async function fetchUnderlyingDay(inst: FnoInstrument, date: string, nowMs = Date.now()): Promise<ReplayUnderlyingPayload> {
  const interval = replayIntervalFor(date, nowMs);
  if (!interval) throw new Error(`Intraday history for ${date} is no longer available from the market-data source.`);
  const open = Date.parse(`${date}T09:15:00+05:30`) / 1000;
  const chart = await fetchChart({ symbol: inst.underlyingYahoo, interval: interval === 60 ? '1m' : '5m', period1: open, period2: open + 6.25 * 3600 + 60, timeoutMs: 10_000 });
  const { bars, missingIntervals } = normalizeSessionBars({ timestamps: chart.timestamps, ...chart.quote }, date, interval);
  const inputs = await priorSessionInputs(inst, date);
  return {
    format: REPLAY_PAYLOAD_FORMAT, id: historicalDatasetId(inst.symbol, date), symbol: inst.symbol, date, intervalSeconds: interval, bars,
    ...inputs, synthetic: false, missingIntervals,
    source: `Yahoo Finance ${interval / 60}-minute ${inst.symbol} candles (${inst.underlyingYahoo})`,
    permission: 'Real underlying candles from the app\'s existing market-data source. Futures and option prices are Algo Insight Black-Scholes model prices on those candles (prior-session volatility), the same model as live F&O practice; not exchange trade records.',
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

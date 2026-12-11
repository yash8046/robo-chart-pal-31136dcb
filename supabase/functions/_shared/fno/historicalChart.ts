/**
 * the upstream historical-candle fetcher for F&O replay.
 *
 * Mirrors the exact endpoints libapp.so uses to render the APK's own chart /
 * replay screens:
 *
 *   Index / cash:
 *     GET /v1/api/charting_service/v4/chart/exchange/{NSE|BSE}/segment/CASH/{SYMBOL}
 *         ?intervalInMinutes=<1|5|15|30|60>&startTimeInMillis=<ms>&endTimeInMillis=<ms>
 *
 *   F&O contract (futures or option):
 *     GET /v1/api/stocks_fo_data/v4/charting_service/chart/exchange/{NSE|BSE}/segment/FNO/{upstreamContractId}
 *         ?intervalInMinutes=…&startTimeInMillis=…&endTimeInMillis=…
 *
 *   MCX commodity:
 *     GET /v1/api/commodity_fo/charting_service/v2/chart/exchange/MCX/segment/COMMODITY/{contractId}
 *         ?intervalInMinutes=…&startTimeInMillis=…&endTimeInMillis=…
 *
 * Response (all three): { candles: [[tsSec, o, h, l, c, volOrNull], ...],
 *   startTimeEpochInMillis, changeValue, changePerc, closingPrice }.
 * Volume is null for index candles and populated for F&O / cash equity.
 *
 * Retention is roughly 1 year of 5-minute history and ~30 days of 1-minute history.
 * On older dates or weekends the server returns `candles: []` with 200.
 */

import type { ReplayBar } from '../replay/types.ts';
import { upstreamBase, upstreamHeaders } from '../upstream/config.ts';


export type MarketSegment = 'CASH' | 'FNO' | 'COMMODITY';
export type AnyExchange = 'NSE' | 'BSE' | 'MCX';

export interface ChartRequest {
  exchange: AnyExchange;
  segment: MarketSegment;
  /** CASH: symbol (NIFTY). FNO: upstreamContractId (NIFTY26DECFUT). MCX: commodity contract id. */
  symbol: string;
  intervalInMinutes: 1 | 5 | 15 | 30 | 60;
  startTimeInMillis: number;
  endTimeInMillis: number;
  timeoutMs?: number;
}

export interface ChartResponse {
  candles: Array<[number, number, number, number, number, number | null]>;
  startTimeEpochInMillis?: number;
  changeValue?: number | null;
  changePerc?: number | null;
  closingPrice?: number | null;
}

export class HistoricalDataError extends Error {
  constructor(message: string, public kind: 'unavailable' | 'rate_limited' | 'schema_changed' | 'restricted') {
    super(message);
  }
}

function chartUrl(req: ChartRequest): string {
  const path = req.segment === 'CASH'
    ? `/v1/api/charting_service/v4/chart/exchange/${req.exchange}/segment/CASH/${encodeURIComponent(req.symbol)}`
    : req.segment === 'FNO'
    ? `/v1/api/stocks_fo_data/v4/charting_service/chart/exchange/${req.exchange}/segment/FNO/${encodeURIComponent(req.symbol)}`
    : `/v1/api/commodity_fo/charting_service/v2/chart/exchange/MCX/segment/COMMODITY/${encodeURIComponent(req.symbol)}`;
  const qs = new URLSearchParams({
    intervalInMinutes: String(req.intervalInMinutes),
    startTimeInMillis: String(req.startTimeInMillis),
    endTimeInMillis: String(req.endTimeInMillis),
  });
  return `${upstreamBase()}${path}?${qs}`;
}

export async function fetchChartCandles(req: ChartRequest): Promise<ChartResponse> {
  const timeoutMs = req.timeoutMs ?? 15000;
  let res: Response;
  try {
    res = await fetch(chartUrl(req), { headers: upstreamHeaders(), signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    throw new HistoricalDataError(`the upstream chart request failed: ${error instanceof Error ? error.message : 'network error'}`, 'unavailable');
  }
  if (res.status === 429) throw new HistoricalDataError('the upstream chart rate limit reached.', 'rate_limited');
  if (res.status === 401 || res.status === 403) throw new HistoricalDataError('the upstream chart access restricted.', 'restricted');
  if (res.status === 500) {
    // the upstream returns 500 with {"error":"Invalid Request"} when the segment/contract shape is wrong.
    const body = await res.text();
    throw new HistoricalDataError(`the upstream chart rejected request: ${body.slice(0, 200)}`, 'schema_changed');
  }
  if (res.status >= 500) throw new HistoricalDataError('the upstream chart server error.', 'unavailable');
  if (res.status !== 200) throw new HistoricalDataError(`Unexpected the upstream chart status ${res.status}.`, 'schema_changed');
  const text = await res.text();
  try {
    const parsed = JSON.parse(text) as ChartResponse;
    if (!Array.isArray(parsed.candles)) throw new Error('missing candles');
    return parsed;
  } catch {
    throw new HistoricalDataError('the upstream chart returned non-JSON.', 'schema_changed');
  }
}

/**
 * Converts the upstream candle rows (bar-start timestamps in seconds, volume may be null)
 * into ReplayBar shape (bar-completion timestamps, volume only when positive).
 * Drops inconsistent rows rather than inventing data, matching the Yahoo path.
 */
export function candlesToReplayBars(response: ChartResponse, intervalSeconds: number): ReplayBar[] {
  const out: ReplayBar[] = [];
  const seen = new Set<number>();
  for (const row of response.candles) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const [start, open, high, low, close, volume] = row;
    if (!Number.isFinite(start) || !Number.isFinite(open) || !Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close)) continue;
    if (open <= 0 || high <= 0 || low <= 0 || close <= 0) continue;
    if (high < Math.max(open, close) || low > Math.min(open, close)) continue;
    const time = start + intervalSeconds;
    if (seen.has(time)) continue;
    seen.add(time);
    const bar: ReplayBar = { time, open, high, low, close };
    if (typeof volume === 'number' && volume > 0) bar.volume = volume;
    out.push(bar);
  }
  out.sort((a, b) => a.time - b.time);
  return out;
}

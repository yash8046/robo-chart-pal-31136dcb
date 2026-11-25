/**
 * Groww historical-candle fetcher for F&O replay.
 *
 * Mirrors the exact endpoints libapp.so uses to render the APK's own chart /
 * replay screens:
 *
 *   Index / cash:
 *     GET /v1/api/charting_service/v4/chart/exchange/{NSE|BSE}/segment/CASH/{SYMBOL}
 *         ?intervalInMinutes=<1|5|15|30|60>&startTimeInMillis=<ms>&endTimeInMillis=<ms>
 *
 *   F&O contract (futures or option):
 *     GET /v1/api/stocks_fo_data/v4/charting_service/chart/exchange/{NSE|BSE}/segment/FNO/{growwContractId}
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

const BASE = 'https://groww.in';
const HEADERS: Record<string, string> = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept': 'application/json, text/plain, */*',
  'Accept-Language': 'en-US,en;q=0.9',
  'x-app-id': 'growwWeb',
  'Origin': 'https://groww.in',
  'Referer': 'https://groww.in/',
};

export type GrowwChartSegment = 'CASH' | 'FNO' | 'COMMODITY';
export type GrowwChartExchange = 'NSE' | 'BSE' | 'MCX';

export interface GrowwChartRequest {
  exchange: GrowwChartExchange;
  segment: GrowwChartSegment;
  /** CASH: symbol (NIFTY). FNO: growwContractId (NIFTY26DECFUT). MCX: commodity contract id. */
  symbol: string;
  intervalInMinutes: 1 | 5 | 15 | 30 | 60;
  startTimeInMillis: number;
  endTimeInMillis: number;
  timeoutMs?: number;
}

export interface GrowwChartResponse {
  candles: Array<[number, number, number, number, number, number | null]>;
  startTimeEpochInMillis?: number;
  changeValue?: number | null;
  changePerc?: number | null;
  closingPrice?: number | null;
}

export class GrowwHistoricalError extends Error {
  constructor(message: string, public kind: 'unavailable' | 'rate_limited' | 'schema_changed' | 'restricted') {
    super(message);
  }
}

function chartUrl(req: GrowwChartRequest): string {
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
  return `${BASE}${path}?${qs}`;
}

export async function fetchGrowwChart(req: GrowwChartRequest): Promise<GrowwChartResponse> {
  const timeoutMs = req.timeoutMs ?? 15000;
  let res: Response;
  try {
    res = await fetch(chartUrl(req), { headers: HEADERS, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    throw new GrowwHistoricalError(`Groww chart request failed: ${error instanceof Error ? error.message : 'network error'}`, 'unavailable');
  }
  if (res.status === 429) throw new GrowwHistoricalError('Groww chart rate limit reached.', 'rate_limited');
  if (res.status === 401 || res.status === 403) throw new GrowwHistoricalError('Groww chart access restricted.', 'restricted');
  if (res.status === 500) {
    // Groww returns 500 with {"error":"Invalid Request"} when the segment/contract shape is wrong.
    const body = await res.text();
    throw new GrowwHistoricalError(`Groww chart rejected request: ${body.slice(0, 200)}`, 'schema_changed');
  }
  if (res.status >= 500) throw new GrowwHistoricalError('Groww chart server error.', 'unavailable');
  if (res.status !== 200) throw new GrowwHistoricalError(`Unexpected Groww chart status ${res.status}.`, 'schema_changed');
  const text = await res.text();
  try {
    const parsed = JSON.parse(text) as GrowwChartResponse;
    if (!Array.isArray(parsed.candles)) throw new Error('missing candles');
    return parsed;
  } catch {
    throw new GrowwHistoricalError('Groww chart returned non-JSON.', 'schema_changed');
  }
}

/**
 * Converts Groww candle rows (bar-start timestamps in seconds, volume may be null)
 * into ReplayBar shape (bar-completion timestamps, volume only when positive).
 * Drops inconsistent rows rather than inventing data, matching the Yahoo path.
 */
export function candlesToReplayBars(response: GrowwChartResponse, intervalSeconds: number): ReplayBar[] {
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

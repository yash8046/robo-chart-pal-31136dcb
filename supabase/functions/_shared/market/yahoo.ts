// _shared/market/yahoo.ts
// Canonical Yahoo Finance fetch + parse. Wraps the two current call sites
// (yahoo-finance and yahoo-finance-fundamentals) so future services can dedupe.
//
// This module deliberately does NOT touch stock_quotes_cache; the caller
// composes cache.ts + this module. That keeps market-service free to change
// cache strategy without touching the fetch layer.

import { fetchWithTimeout } from "../edgeGuard.ts";
import { UpstreamError } from "../http/errors.ts";

const CHART_BASE = "https://query1.finance.yahoo.com/v8/finance/chart";
const QS_BASE    = "https://query1.finance.yahoo.com/v10/finance/quoteSummary";

const DEFAULT_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36",
  "Accept": "application/json,text/plain,*/*",
  "Accept-Language": "en-US,en;q=0.9",
};

export interface YahooChartOpts {
  symbol: string;
  interval?: string;   // e.g. '1m','5m','1d'
  range?: string;      // e.g. '1d','5d','1mo'
  /** Explicit window in epoch seconds; used instead of `range` when both are set. */
  period1?: number;
  period2?: number;
  region?: string;
  includePrePost?: boolean;
  timeoutMs?: number;
}

export interface YahooQuote {
  symbol: string;
  regularMarketPrice: number | null;
  previousClose: number | null;
  currency: string | null;
  exchangeTimezoneName: string | null;
  raw: unknown;
}

/**
 * Fetch /v8/chart. Returns parsed meta + timestamp/quote arrays. Throws
 * UpstreamError on Yahoo error / non-2xx.
 */
export async function fetchChart(opts: YahooChartOpts): Promise<{
  meta: Record<string, unknown>;
  timestamps: number[];
  quote: {
    open: (number | null)[];
    high: (number | null)[];
    low: (number | null)[];
    close: (number | null)[];
    volume: (number | null)[];
  };
  raw: unknown;
}> {
  const url = new URL(`${CHART_BASE}/${encodeURIComponent(opts.symbol)}`);
  if (opts.interval) url.searchParams.set("interval", opts.interval);
  if (opts.period1 !== undefined && opts.period2 !== undefined) {
    url.searchParams.set("period1", String(Math.floor(opts.period1)));
    url.searchParams.set("period2", String(Math.floor(opts.period2)));
  } else if (opts.range) url.searchParams.set("range", opts.range);
  if (opts.region) url.searchParams.set("region", opts.region);
  url.searchParams.set("includePrePost", String(!!opts.includePrePost));

  const res = await fetchWithTimeout(url, {
    headers: DEFAULT_HEADERS,
    timeoutMs: opts.timeoutMs ?? 8000,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new UpstreamError(`Yahoo chart ${res.status}: ${text.slice(0, 200)}`);
  }
  let json: {
    chart?: {
      result?: Array<{
        meta?: Record<string, unknown>;
        timestamp?: number[];
        indicators?: { quote?: Array<Record<string, (number | null)[]>> };
      }>;
      error?: { description?: string } | null;
    };
  };
  try { json = JSON.parse(text); } catch {
    throw new UpstreamError("Yahoo chart: invalid JSON");
  }
  if (json.chart?.error) {
    throw new UpstreamError(`Yahoo chart error: ${json.chart.error?.description ?? "unknown"}`);
  }
  const r = json.chart?.result?.[0];
  if (!r) throw new UpstreamError("Yahoo chart: empty result");
  const q = r.indicators?.quote?.[0] ?? {};
  return {
    meta: r.meta ?? {},
    timestamps: r.timestamp ?? [],
    quote: {
      open:   q.open   ?? [],
      high:   q.high   ?? [],
      low:    q.low    ?? [],
      close:  q.close  ?? [],
      volume: q.volume ?? [],
    },
    raw: json,
  };
}

/** Convenience: pull the current price from a chart response. */
export async function fetchLivePrice(symbol: string): Promise<YahooQuote> {
  const c = await fetchChart({ symbol, interval: "1m", range: "1d", timeoutMs: 6000 });
  const meta = c.meta as Record<string, unknown>;
  return {
    symbol,
    regularMarketPrice: (meta.regularMarketPrice as number) ?? null,
    previousClose:      (meta.chartPreviousClose as number)
                     ?? (meta.previousClose as number)
                     ?? null,
    currency:           (meta.currency as string) ?? null,
    exchangeTimezoneName: (meta.exchangeTimezoneName as string) ?? null,
    raw: meta,
  };
}

/**
 * Fetch /v10/quoteSummary. `modules` is a comma-joined list, e.g.
 * "summaryDetail,defaultKeyStatistics,financialData".
 */
export async function fetchQuoteSummary(
  symbol: string,
  modules: string,
  opts: { timeoutMs?: number } = {},
): Promise<Record<string, unknown>> {
  const url = new URL(`${QS_BASE}/${encodeURIComponent(symbol)}`);
  url.searchParams.set("modules", modules);
  const res = await fetchWithTimeout(url, {
    headers: DEFAULT_HEADERS,
    timeoutMs: opts.timeoutMs ?? 8000,
  });
  const text = await res.text();
  if (!res.ok) throw new UpstreamError(`Yahoo qs ${res.status}: ${text.slice(0, 200)}`);
  const json = JSON.parse(text);
  const r = json?.quoteSummary?.result?.[0];
  if (!r) throw new UpstreamError("Yahoo qs: empty result");
  return r as Record<string, unknown>;
}

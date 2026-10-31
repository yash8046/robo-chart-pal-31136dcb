// _shared/market/batchQuotes.ts
// Batched stock quotes via Yahoo /v8/finance/spark (the endpoint market-movers
// already uses). Request-tested limit: 20 symbols per request — 21+ returns
// HTTP 400 "Number of symbols needs to be less than or equal to 20".
//
// Never converts a failure into "no movers": every batch outcome is recorded
// and callers receive requested / received / missing explicitly.

import { getYahooBase } from "../apiSettings.ts";

export const SPARK_BATCH_LIMIT = 20;
const CONCURRENCY = 4;
const TIMEOUT_MS = 8000;
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36",
  "Accept": "application/json,text/plain,*/*",
};

export interface BatchQuote { symbol: string; price: number; previousClose: number; changePct: number; closes?: number[]; sourceAt?: number }

export interface BatchQuoteOptions {
  /** Provider bar interval; "1d" (default) for change-only, "5m" for an intraday series. */
  interval?: "1d" | "5m";
  /** Include the cleaned close series on each quote. */
  withSeries?: boolean;
}

export interface BatchFailure {
  batch: number; symbols: string[]; status: number | null; error: string; at: string; attempts: number;
}

export interface BatchQuoteResult {
  provider: "yahoo_spark";
  quotes: Map<string, BatchQuote>;
  requested: number;
  received: number;
  missing: string[];
  provider_requests: number;
  batches: number;
  symbols_per_request: number[];
  failures: BatchFailure[];
  /** true when no batch succeeded at all */
  all_failed: boolean;
}

function parseSpark(json: any, out: Map<string, BatchQuote>, withSeries = false) {
  // Two observed shapes: { SYM: {...} } and { spark: { result: [{symbol, response:[{meta}]}] } }
  const clean = (a: unknown) => Array.isArray(a) ? a.filter((v): v is number => typeof v === "number" && Number.isFinite(v)) : [];
  const add = (sym: string, price: unknown, prev: unknown, closes: unknown, timestamp?: unknown) => {
    const p = Number(price), pc = Number(prev);
    if (!sym || !Number.isFinite(p) || p <= 0 || !Number.isFinite(pc) || pc <= 0) return;
    const q: BatchQuote = { symbol: sym.toUpperCase(), price: p, previousClose: pc, changePct: ((p - pc) / pc) * 100 };
    const source = Number(timestamp); if (Number.isFinite(source) && source > 0) q.sourceAt = source * 1000;
    if (withSeries) q.closes = clean(closes);
    out.set(q.symbol, q);
  };
  if (json?.spark?.result) {
    for (const r of json.spark.result || []) {
      const resp = r?.response?.[0];
      const meta = resp?.meta;
      if (meta) add(r.symbol, meta.regularMarketPrice, meta.previousClose ?? meta.chartPreviousClose, resp?.indicators?.quote?.[0]?.close, meta.regularMarketTime ?? resp?.timestamp?.at(-1));
    }
    return;
  }
  for (const [k, v] of Object.entries(json || {})) {
    const e = v as any;
    if (!e || typeof e !== "object") continue;
    const price = e.fulldayPrice ?? clean(e.close).at(-1) ?? null;
    add(e.symbol || k, price, e.previousClose ?? e.chartPreviousClose, e.close, e.timestamp?.at(-1));
  }
}

async function fetchBatch(base: string, symbols: string[], interval: string): Promise<{ ok: true; json: any } | { ok: false; status: number | null; error: string; retryable: boolean }> {
  const url = `${base}/v8/finance/spark?symbols=${symbols.map(encodeURIComponent).join(",")}&range=1d&interval=${interval}`;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers: HEADERS, signal: ctl.signal });
    const text = await res.text();
    if (!res.ok) return { ok: false, status: res.status, error: text.slice(0, 200), retryable: res.status === 429 || res.status >= 500 };
    try { return { ok: true, json: JSON.parse(text) }; }
    catch { return { ok: false, status: res.status, error: "invalid JSON", retryable: true }; }
  } catch (e) {
    return { ok: false, status: null, error: String(e).slice(0, 200), retryable: true };
  } finally { clearTimeout(t); }
}

/** Deduplicated, chunked, bounded-concurrency quote fetch with one retry for transient errors. */
export async function getBatchStockQuotes(symbols: Iterable<string>, opts: BatchQuoteOptions = {}): Promise<BatchQuoteResult> {
  const interval = opts.interval ?? "1d";
  const uniq = [...new Set([...symbols].map((s) => String(s || "").trim().toUpperCase()).filter(Boolean))];
  const chunks: string[][] = [];
  for (let i = 0; i < uniq.length; i += SPARK_BATCH_LIMIT) chunks.push(uniq.slice(i, i + SPARK_BATCH_LIMIT));
  const quotes = new Map<string, BatchQuote>();
  const failures: BatchFailure[] = [];
  let providerRequests = 0, okBatches = 0;
  const base = chunks.length ? await getYahooBase() : "";

  let next = 0;
  const worker = async () => {
    while (next < chunks.length) {
      const idx = next++;
      const chunk = chunks[idx];
      let attempts = 0;
      for (;;) {
        attempts++; providerRequests++;
        const r = await fetchBatch(base, chunk, interval);
        if (r.ok) { parseSpark(r.json, quotes, !!opts.withSeries); okBatches++; break; }
        if (r.retryable && attempts < 2) { await new Promise((s) => setTimeout(s, 400)); continue; }
        failures.push({ batch: idx + 1, symbols: chunk, status: r.status, error: r.error, at: new Date().toISOString(), attempts });
        break;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, chunks.length) }, worker));

  const missing = uniq.filter((s) => !quotes.has(s));
  return {
    provider: "yahoo_spark",
    quotes,
    requested: uniq.length,
    received: uniq.length - missing.length,
    missing,
    provider_requests: providerRequests,
    batches: chunks.length,
    symbols_per_request: chunks.map((c) => c.length),
    failures,
    all_failed: chunks.length > 0 && okBatches === 0,
  };
}

/** Compact, storable summary of a batch result for job-run records. */
export function quoteStats(r: BatchQuoteResult) {
  return {
    provider: r.provider, requested: r.requested, received: r.received,
    missing_count: r.missing.length, missing: r.missing.slice(0, 50),
    provider_requests: r.provider_requests, batches: r.batches,
    symbols_per_request: r.symbols_per_request, failures: r.failures,
  };
}

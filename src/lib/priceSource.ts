// Unified price fetcher with source tracing.
//
// ZS-parity data flow (user ask: "use Groww endpoints everywhere, Yahoo as
// fallback, trace every source"):
//
//   NSE / BSE symbol  → Groww `market-data action: 'quotes'` (same
//                       upstream endpoint the ZS APK uses for watchlist /
//                       portfolio refresh). On empty/missing/error → Yahoo.
//   US / other symbol → Yahoo directly (Groww doesn't cover US cash).
//
// Every price carries a `source` tag ('groww-upstream' | 'yahoo-finance' |
// 'cache' | 'unavailable') so the portfolio/watchlist can show a provenance
// badge next to the number, instead of silently flipping between data feeds.

import { getStockQuotes, type StockQuote, type NseExchange } from '@/lib/stocks/stocksApi';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { isIndianYahooSymbol } from '@/lib/tradePriceSafety';

export type PriceSource = 'groww-upstream' | 'yahoo-finance' | 'cache' | 'unavailable';

export interface PricedSymbol {
  /** NSE/BSE ticker, e.g. "RELIANCE". */
  symbol: string;
  /** Optional Yahoo symbol fallback, e.g. "RELIANCE.NS" or "AAPL". */
  yahooSymbol?: string | null;
  /** NSE/BSE segment hint. Defaults to NSE. US symbols are routed to Yahoo. */
  exchange?: NseExchange;
}

export interface PricedResult {
  symbol: string;
  price: number | null;
  prevClose: number | null;
  dayChange: number | null;
  dayChangePct: number | null;
  source: PriceSource;
  fetchedAt: number;
}

/** True when the symbol must go through Yahoo (US equities, no Groww coverage). */
export function mustUseYahoo(entry: PricedSymbol): boolean {
  // Explicit yahoo tickers like AAPL, TSLA (no .NS/.BO suffix) go to Yahoo.
  if (entry.yahooSymbol && !isIndianYahooSymbol(entry.yahooSymbol)) return true;
  return false;
}

/** Fetches a batch of prices with Groww primary + Yahoo fallback. Preserves
 *  input order in the returned map so callers can iterate deterministically. */
export async function fetchPrices(symbols: PricedSymbol[]): Promise<Map<string, PricedResult>> {
  const out = new Map<string, PricedResult>();
  const now = Date.now();
  if (!symbols.length) return out;

  // Partition by routing.
  const indianBySym = new Map<string, PricedSymbol>();
  const usOnly: PricedSymbol[] = [];
  for (const s of symbols) {
    if (mustUseYahoo(s)) usOnly.push(s);
    else indianBySym.set(s.symbol.toUpperCase(), s);
  }

  // ── Groww batch for Indian symbols. Split by exchange so the request
  // matches what the upstream expects (NSE vs BSE). Most of our assets
  // are NSE; BSE is rare, so we usually make a single call.
  const needsYahooFallback: PricedSymbol[] = [];
  const nse: string[] = [];
  const bse: string[] = [];
  for (const [sym, entry] of indianBySym) {
    (entry.exchange === 'BSE' ? bse : nse).push(sym);
  }

  const batchFetch = async (list: string[], ex: NseExchange) => {
    if (!list.length) return;
    try {
      const quotes = await getStockQuotes(list, ex);
      for (const sym of list) {
        const q = quotes.get(sym);
        if (q && q.ltp != null && q.ltp > 0) {
          out.set(sym, quoteToResult(sym, q, 'groww-upstream', now));
        } else {
          const entry = indianBySym.get(sym);
          if (entry) needsYahooFallback.push(entry);
        }
      }
    } catch {
      for (const sym of list) {
        const entry = indianBySym.get(sym);
        if (entry) needsYahooFallback.push(entry);
      }
    }
  };
  await Promise.all([batchFetch(nse, 'NSE'), batchFetch(bse, 'BSE')]);

  // ── Yahoo fallback for Groww misses + US symbols (one request per
  // ticker; Yahoo's chart endpoint is per-symbol). Settled concurrently.
  const yahooTargets = [...needsYahooFallback, ...usOnly];
  await Promise.allSettled(
    yahooTargets.map(async entry => {
      const ySym = entry.yahooSymbol || entry.symbol;
      try {
        const data = await fetchYahooFinanceData(ySym, '1D', false, undefined, true, !!entry.yahooSymbol);
        const price = data.regularMarketPrice || data.candles?.at(-1)?.close || null;
        if (price && price > 0) {
          const prev = data.previousClose ?? null;
          const dayChg = prev != null ? price - prev : null;
          const dayPct = prev && prev > 0 ? ((price - prev) / prev) * 100 : null;
          out.set(entry.symbol.toUpperCase(), {
            symbol: entry.symbol,
            price,
            prevClose: prev,
            dayChange: dayChg,
            dayChangePct: dayPct,
            source: 'yahoo-finance',
            fetchedAt: now,
          });
        } else if (!out.has(entry.symbol.toUpperCase())) {
          out.set(entry.symbol.toUpperCase(), unavailable(entry.symbol, now));
        }
      } catch {
        if (!out.has(entry.symbol.toUpperCase())) {
          out.set(entry.symbol.toUpperCase(), unavailable(entry.symbol, now));
        }
      }
    }),
  );

  // Any symbol that never resolved — mark unavailable so the caller can
  // badge it rather than showing a stale price as "live".
  for (const s of symbols) {
    const key = s.symbol.toUpperCase();
    if (!out.has(key)) out.set(key, unavailable(s.symbol, now));
  }
  return out;
}

/** Single-symbol convenience wrapper. */
export async function fetchPrice(entry: PricedSymbol): Promise<PricedResult> {
  const map = await fetchPrices([entry]);
  return map.get(entry.symbol.toUpperCase()) ?? unavailable(entry.symbol, Date.now());
}

function quoteToResult(symbol: string, q: StockQuote, source: PriceSource, at: number): PricedResult {
  return {
    symbol,
    price: q.ltp ?? null,
    prevClose: q.close ?? null,
    dayChange: q.dayChange ?? null,
    dayChangePct: q.dayChangePerc ?? null,
    source,
    fetchedAt: at,
  };
}

function unavailable(symbol: string, at: number): PricedResult {
  return {
    symbol,
    price: null,
    prevClose: null,
    dayChange: null,
    dayChangePct: null,
    source: 'unavailable',
    fetchedAt: at,
  };
}

/** Short display label for the provenance badge next to a price. */
export function priceSourceLabel(source: PriceSource): string {
  switch (source) {
    case 'groww-upstream': return 'Groww';
    case 'yahoo-finance':  return 'Yahoo';
    case 'cache':          return 'Cached';
    case 'unavailable':    return '—';
  }
}

/** Tailwind color class for the badge. */
export function priceSourceColor(source: PriceSource): string {
  switch (source) {
    case 'groww-upstream': return 'border-primary/40 bg-primary/10 text-primary';
    case 'yahoo-finance':  return 'border-warning/40 bg-warning/10 text-warning';
    case 'cache':          return 'border-border/50 bg-card/40 text-muted-foreground';
    case 'unavailable':    return 'border-border/50 bg-card/40 text-muted-foreground';
  }
}

// market-data — single edge function that exposes the upstream cash-segment data:
// live quote, historical candles, company details, symbol search.
//
// Anonymous-friendly (deployed to the user's own Supabase alongside fno-live).
// Routes:
//   { action: 'quote',   symbol, exchange? }
//   { action: 'quotes',  symbols: string[], exchange? }   // up to 50 at a time
//   { action: 'indices', symbols: string[], exchange? }   // single batched the upstream call
//   { action: 'chart',   symbol, intervalInMinutes, startTimeInMillis, endTimeInMillis, exchange? }
//   { action: 'company', searchId? , ticker? }             // one of the two
//   { action: 'search',  query, limit? }

import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { anonRateKey, authenticateOptional, priceRateLimit } from '../_shared/edgeGuard.ts';
import {
  fetchCompanyDetails,
  fetchIndicesList,
  fetchMarketDepth,
  fetchFnoMarketDepth,
  fetchStockChart,
  fetchStockQuote,
  fetchStockQuotes,
  MarketDataError,
  resolveStockSearchId,
  searchStocks,
  type NseExchange,
  type ChartInterval,
} from '../_shared/stocksData/stocks.ts';
import { fetchChartCandles as fetchMcxCommodityChart } from '../_shared/fno/historicalChart.ts';
import { diagnoseAuthenticatedChart, fetchAuthenticatedChart, probeChartAuth, resolveContractIdViaSearch } from '../_shared/fno/chartAuth.ts';

const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

/** Several sources are tried one after the other, so none may take all the time the app waits. */
const CHART_PATIENCE_MS = 5_000;
const ALLOWED_INTERVALS: readonly ChartInterval[] = [1, 5, 15, 30, 60, 1440];
const isExchange = (v: unknown): v is NseExchange => v === 'NSE' || v === 'BSE';
const isInterval = (v: unknown): v is ChartInterval => typeof v === 'number' && (ALLOWED_INTERVALS as readonly number[]).includes(v);

function errFor(e: unknown): Response {
  if (e instanceof MarketDataError) {
    const code = e.kind;
    // AGENTS.md rule: provider outages return typed unavailable, not HTTP
    // server errors. `not_found` is a per-symbol condition (a delisted or
    // recently-restructured ticker — e.g. TATAMOTORS after its Nov-26
    // demerger into TATAMOTORSSEL / TATAMOTORSFIN — still exists upstream
    // at Yahoo, so the caller falls through). Surfacing it as HTTP 404
    // trips the fetch interceptor and spams the console; a 200 body with
    // `status: 'unavailable', code: 'not_found'` lets callers (that already
    // null-check the result) handle it silently.
    const status = code === 'rate_limited' ? 429 : code === 'restricted' ? 403 : code === 'not_found' ? 200 : 502;
    return respond({ status: 'unavailable', code, message: e.message }, status);
  }
  return respond({ status: 'unavailable', code: 'unavailable', message: e instanceof Error ? e.message : 'Market data unavailable.' }, 502);
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405);
  const auth = await authenticateOptional(req, corsHeaders);
  if (auth.error) return auth.error;
  const rateKey = auth.userId ?? anonRateKey(req);
  const limit = await priceRateLimit({ scope: 'market-data', key: rateKey, max: 300, windowSeconds: 60 });
  if (!limit.allowed) return respond({ error: 'Too many stock requests. Wait a moment.' }, 429);

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; }
  catch { return respond({ error: 'Invalid JSON body.' }, 400); }
  const action = typeof body.action === 'string' ? body.action : '';

  try {
    if (action === 'quote') {
      const symbol = typeof body.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
      if (!/^[A-Z0-9&-]{1,20}$/.test(symbol)) return respond({ error: 'Invalid symbol.' }, 400);
      const exchange: NseExchange = isExchange(body.exchange) ? body.exchange : 'NSE';
      return respond({ status: 'available', quote: await fetchStockQuote(symbol, exchange) });
    }

    if (action === 'depth') {
      const symbol = typeof body.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
      if (!/^[A-Z0-9&-]{1,20}$/.test(symbol)) return respond({ error: 'Invalid symbol.' }, 400);
      const exchange: NseExchange = isExchange(body.exchange) ? body.exchange : 'NSE';
      return respond({ status: 'available', depth: await fetchMarketDepth(symbol, exchange) });
    }

    if (action === 'depth-fno') {
      // F&O / commodity contract depth. contractId is Groww's instrument
      // code (NIFTY26D2225700CE, NIFTY26DECFUT, GOLD26DECFUT …) — up to
      // 32 chars, letters + digits only. Accepts MCX for commodities;
      // the underlying fetcher routes to the right endpoint (NSE/BSE
      // hit stocks_fo_data, MCX hits commodity_fo).
      const contractId = typeof body.contractId === 'string' ? body.contractId.trim().toUpperCase() : '';
      if (!/^[A-Z0-9]{1,32}$/.test(contractId)) return respond({ error: 'Invalid contractId.' }, 400);
      const rawExch = body.exchange === 'MCX' ? 'MCX' : (isExchange(body.exchange) ? body.exchange : 'NSE');
      return respond({ status: 'available', depth: await fetchFnoMarketDepth(contractId, rawExch) });
    }

    if (action === 'quotes') {
      const list = Array.isArray(body.symbols) ? body.symbols.filter(s => typeof s === 'string') as string[] : [];
      if (!list.length || list.length > 50) return respond({ error: 'symbols must be 1–50 strings.' }, 400);
      const exchange: NseExchange = isExchange(body.exchange) ? body.exchange : 'NSE';
      const quotes = await fetchStockQuotes(list, exchange);
      // Emit as object keyed by symbol — lets callers look up O(1).
      const out: Record<string, unknown> = {};
      for (const [k, v] of quotes) out[k] = v;
      return respond({ status: 'available', quotes: out, missing: list.map(s => s.toUpperCase()).filter(s => !quotes.has(s)) });
    }

    if (action === 'indices') {
      // ZeroStake's `nse_indices` / `bse_indices` routes map to a single
      // batched the upstream call: /accord_points/.../latest_indices_ohlc/COMMA,LIST.
      // One request returns NIFTY + SENSEX + BANKNIFTY + … in one payload,
      // so the top ticker no longer fans out N request per tick.
      const list = Array.isArray(body.symbols) ? body.symbols.filter(s => typeof s === 'string') as string[] : [];
      if (!list.length || list.length > 20) return respond({ error: 'symbols must be 1–20 strings.' }, 400);
      const exchange: NseExchange = isExchange(body.exchange) ? body.exchange : 'NSE';
      const quotes = await fetchIndicesList(list, exchange);
      const out: Record<string, unknown> = {};
      for (const [k, v] of quotes) out[k] = v;
      return respond({ status: 'available', indices: out, missing: list.map(s => s.toUpperCase()).filter(s => !quotes.has(s)) });
    }

    if (action === 'chart') {
      // ZeroStake-equivalent chart proxy:
      //   1. If UPSTREAM_SESSION_COOKIE (or _BEARER / _X_API_KEY) is set, call
      //      Upstream chart service directly with the credential — same
      //      mechanism ZeroStake's super.zerostake.in/v1/history uses.
      //      Accurate, intraday, matches a signed-in the upstream tab.
      //   2. Otherwise fall through to the unauthenticated path:
      //      - NSE/BSE cash: the upstream charting_service v4 (works anon)
      //      - MCX commodity: the upstream commodity_fo v2 (returns [] anon);
      //        the terminal has its own Yahoo fallback (GC=F / SI=F / …).
      const symbol = typeof body.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
      if (!/^[A-Z0-9_&-]{1,40}$/.test(symbol)) return respond({ error: 'Invalid symbol.' }, 400);
      const intervalInMinutes = Number(body.intervalInMinutes);
      if (!isInterval(intervalInMinutes)) return respond({ error: `intervalInMinutes must be one of ${ALLOWED_INTERVALS.join(',')}.` }, 400);
      const startTimeInMillis = Number(body.startTimeInMillis);
      const endTimeInMillis = Number(body.endTimeInMillis);
      if (!Number.isFinite(startTimeInMillis) || !Number.isFinite(endTimeInMillis) || endTimeInMillis <= startTimeInMillis)
        return respond({ error: 'startTimeInMillis / endTimeInMillis invalid.' }, 400);
      const rawExch = body.exchange === 'MCX' ? 'MCX' : (isExchange(body.exchange) ? body.exchange : 'NSE');

      const auth = probeChartAuth();
      // Optional {symbol, kind, expiry, strike?, side?} used to look up the
      // canonical contract id via the upstream's own search. Handles SENSEX weekly
      // (D03), MCX monthly and NIFTY/BANKNIFTY weeklies (whose id grammar
      // differs from the monthly {YY}{MMM} shape the client builds).
      const hint = body.resolveHint as { symbol?: string; kind?: 'futures' | 'options'; expiry?: string; strike?: number; side?: 'CE' | 'PE' } | undefined;
      if (auth.hasCredential) {
        const classify = (sym: string): 'CASH' | 'FNO' | 'COMMODITY' =>
          rawExch === 'MCX'
            ? 'COMMODITY'
            : /\d/.test(sym) && /(FUT|CE|PE)$/.test(sym)
              ? 'FNO'
              : 'CASH';
        let effSymbol = symbol;
        // Options can be weekly OR monthly. The client always builds the
        // monthly {SYMBOL}{YY}{MMM}{STRIKE}{CE|PE} grammar, so a weekly expiry
        // lands on the monthly contract (e.g. `NIFTY25DEC25700CE` returns the
        // 25-Dec monthly candles even when the user is viewing 08-Dec weekly).
        // Resolve via the upstream search FIRST whenever we have a hint — the
        // resolver reads the canonical id from the upstream's own search payload.
        if (hint?.kind === 'options' && hint?.expiry) {
          const resolved = await resolveContractIdViaSearch({
            symbol: hint.symbol ?? symbol,
            kind: hint.kind,
            expiry: hint.expiry,
            strike: hint.strike,
            side: hint.side,
            exchange: rawExch,
          });
          if (resolved) effSymbol = resolved.toUpperCase();
        }
        let authed = await fetchAuthenticatedChart({
          exchange: rawExch,
          segment: classify(effSymbol),
          symbol: effSymbol,
          intervalInMinutes: intervalInMinutes as 1 | 5 | 15 | 30 | 60 | 1440,
          startTimeInMillis,
          endTimeInMillis,
          timeoutMs: CHART_PATIENCE_MS,
        });
        // Futures hint — resolver only kicks in on an empty response (the
        // {YY}{MMM}FUT grammar is stable for NSE/BSE monthly futures).
        if ((!authed || !authed.candles?.length) && hint?.kind === 'futures' && hint?.expiry) {
          const resolved = await resolveContractIdViaSearch({
            symbol: hint.symbol ?? symbol,
            kind: hint.kind,
            expiry: hint.expiry,
            exchange: rawExch,
          });
          if (resolved && resolved.toUpperCase() !== effSymbol.toUpperCase()) {
            effSymbol = resolved.toUpperCase();
            authed = await fetchAuthenticatedChart({
              exchange: rawExch,
              segment: classify(effSymbol),
              symbol: effSymbol,
              intervalInMinutes: intervalInMinutes as 1 | 5 | 15 | 30 | 60 | 1440,
              startTimeInMillis,
              endTimeInMillis,
              timeoutMs: CHART_PATIENCE_MS,
            });
          }
        }
        if (authed && authed.candles?.length) {
          return respond({ status: 'available', source: 'upstream-auth', via: auth.via, symbol: effSymbol, resolvedFrom: effSymbol !== symbol ? symbol : undefined, exchange: rawExch, intervalInMinutes, ...authed });
        }
        // Credential present but returned empty — fall through to the
        // unauthenticated paths below so the user still sees something.
      }

      if (rawExch === 'MCX') {
        if (![1, 5, 15, 30, 60].includes(intervalInMinutes)) {
          return respond({ error: 'MCX chart: interval must be 1/5/15/30/60.' }, 400);
        }
        const chart = await fetchMcxCommodityChart({
          exchange: 'MCX',
          segment: 'COMMODITY',
          symbol,
          intervalInMinutes: intervalInMinutes as 1 | 5 | 15 | 30 | 60,
          startTimeInMillis,
          endTimeInMillis,
          timeoutMs: CHART_PATIENCE_MS,
        });
        return respond({ status: 'available', source: 'upstream-anon', symbol, exchange: 'MCX', intervalInMinutes, ...chart });
      }

      // Anon F&O path — the upstream F&O chart endpoint accepts unauthenticated
      // reads at 5/15/30/60 min with per-contract day-volume. Route via the
      // FNO segment (fetchChartCandles) when the symbol carries F&O digits and
      // a CE/PE/FUT suffix. Resolve first through the upstream search when a hint
      // is present, so weekly option ids come out right.
      const anonHint = body.resolveHint as { symbol?: string; kind?: 'futures' | 'options'; expiry?: string; strike?: number; side?: 'CE' | 'PE' } | undefined;
      const looksLikeFno = /\d/.test(symbol) && /(FUT|CE|PE)$/.test(symbol);
      if (looksLikeFno || (anonHint?.kind === 'options' || anonHint?.kind === 'futures')) {
        let effSymbol = symbol;
        if (anonHint?.kind && anonHint?.expiry) {
          const resolved = await resolveContractIdViaSearch({
            symbol: anonHint.symbol ?? symbol,
            kind: anonHint.kind,
            expiry: anonHint.expiry,
            strike: anonHint.strike,
            side: anonHint.side,
            exchange: rawExch,
          });
          if (resolved) effSymbol = resolved.toUpperCase();
        }
        try {
          const fno = await fetchMcxCommodityChart({
            exchange: rawExch,
            segment: 'FNO',
            symbol: effSymbol,
            intervalInMinutes: intervalInMinutes as 1 | 5 | 15 | 30 | 60,
            startTimeInMillis,
            endTimeInMillis,
            timeoutMs: CHART_PATIENCE_MS,
          });
          if (fno.candles?.length) {
            return respond({ status: 'available', source: 'upstream-anon', symbol: effSymbol, resolvedFrom: effSymbol !== symbol ? symbol : undefined, exchange: rawExch, intervalInMinutes, ...fno });
          }
        } catch { /* fall through to cash fetcher below so stock F&O stock-id still works */ }
      }
      const chart = await fetchStockChart(symbol, { intervalInMinutes, startTimeInMillis, endTimeInMillis, exchange: rawExch });
      return respond({ status: 'available', source: 'upstream-anon', symbol, exchange: rawExch, intervalInMinutes, ...chart });
    }

    // Diagnostic — the client can check whether chart auth is live without
    // guessing from empty payloads.
    if (action === 'chart-auth-probe') {
      return respond({ status: 'available', probe: probeChartAuth() });
    }

    // Client-callable: given {symbol, kind, expiry, strike?, side?, exchange},
    // return the upstream canonical contract id. The app uses this to chart any
    // F&O contract across NSE/BSE/MCX without knowing their id grammars.
    if (action === 'resolve-contract') {
      const symbol = typeof body.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
      const kind = body.kind === 'futures' || body.kind === 'options' ? body.kind : null;
      const expiry = typeof body.expiry === 'string' ? body.expiry.trim() : '';
      if (!symbol || !kind || !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) {
        return respond({ error: 'resolve-contract needs symbol, kind, expiry (yyyy-mm-dd).' }, 400);
      }
      const exchange = body.exchange === 'MCX' || body.exchange === 'BSE' ? body.exchange : 'NSE';
      const strike = kind === 'options' ? Number(body.strike) : undefined;
      const side = body.side === 'CE' || body.side === 'PE' ? body.side : undefined;
      if (kind === 'options' && (!Number.isFinite(strike) || !side)) {
        return respond({ error: 'options need strike + side (CE|PE).' }, 400);
      }
      const id = await resolveContractIdViaSearch({ symbol, kind, expiry, strike, side, exchange });
      return respond({ status: 'available', contractId: id, exchange });
    }

    // Diagnostic — raw call against the upstream with the configured credential.
    // Returns the HTTP status + first 400 chars of the body so we can see
    // exactly why candles come back empty. Never exposes cookie/bearer.
    if (action === 'chart-auth-diagnose') {
      const symbol = typeof body.symbol === 'string' ? body.symbol.trim().toUpperCase() : 'RELIANCE';
      const exchange = body.exchange === 'MCX' ? 'MCX' : (isExchange(body.exchange) ? body.exchange : 'NSE');
      const segment: 'CASH' | 'FNO' | 'COMMODITY' = exchange === 'MCX' ? 'COMMODITY' : /\d/.test(symbol) && /(FUT|CE|PE)$/.test(symbol) ? 'FNO' : 'CASH';
      const intervalInMinutes = (isInterval(body.intervalInMinutes) ? body.intervalInMinutes : 1440) as 1 | 5 | 15 | 30 | 60 | 1440;
      const end = Date.now();
      const start = end - 30 * 86400_000;
      const diag = await diagnoseAuthenticatedChart({ exchange, segment, symbol, intervalInMinutes, startTimeInMillis: start, endTimeInMillis: end });
      return respond({ status: 'available', diag });
    }

    if (action === 'company') {
      let searchId = typeof body.searchId === 'string' ? body.searchId.trim() : '';
      if (!searchId && typeof body.ticker === 'string') {
        const resolved = await resolveStockSearchId(body.ticker.trim().toUpperCase());
        if (!resolved) return respond({ status: 'unavailable', code: 'not_found', message: `No the upstream company for ${body.ticker}.` }, 404);
        searchId = resolved;
      }
      if (!searchId) return respond({ error: 'Pass searchId or ticker.' }, 400);
      const details = await fetchCompanyDetails(searchId);
      if (!details) return respond({ status: 'unavailable', code: 'not_found', message: `No company payload for ${searchId}.` }, 404);
      return respond({ status: 'available', company: details });
    }

    if (action === 'search') {
      const query = typeof body.query === 'string' ? body.query.trim() : '';
      if (!query) return respond({ error: 'query is required.' }, 400);
      const n = Number(body.limit);
      const lim = Number.isFinite(n) && n > 0 ? Math.min(25, Math.floor(n)) : 10;
      return respond({ status: 'available', hits: await searchStocks(query, lim) });
    }

    return respond({ error: `Unknown action "${action}". Use quote | quotes | indices | chart | company | search.` }, 400);
  } catch (e) {
    console.error('[market-data] failed', e instanceof Error ? e.message : e);
    return errFor(e);
  }
});

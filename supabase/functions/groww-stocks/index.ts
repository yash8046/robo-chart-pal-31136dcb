// groww-stocks — single edge function that exposes Groww's cash-segment data:
// live quote, historical candles, company details, symbol search.
//
// Anonymous-friendly (deployed to the user's own Supabase alongside fno-live).
// Routes:
//   { action: 'quote',   symbol, exchange? }
//   { action: 'quotes',  symbols: string[], exchange? }   // up to 50 at a time
//   { action: 'chart',   symbol, intervalInMinutes, startTimeInMillis, endTimeInMillis, exchange? }
//   { action: 'company', searchId? , ticker? }             // one of the two
//   { action: 'search',  query, limit? }

import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { anonRateKey, authenticateOptional, rateLimitCheck } from '../_shared/edgeGuard.ts';
import {
  fetchGrowwCompanyDetails,
  fetchGrowwStockChart,
  fetchGrowwStockQuote,
  fetchGrowwStockQuotes,
  GrowwStocksError,
  resolveGrowwSearchId,
  searchGroww,
  type GrowwExchange,
  type GrowwInterval,
} from '../_shared/groww/stocks.ts';
import { fetchGrowwChart as fetchMcxCommodityChart } from '../_shared/fno/growwHistorical.ts';
import { fetchAuthenticatedGrowwChart, probeGrowwAuth } from '../_shared/fno/growwChartAuth.ts';

const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const ALLOWED_INTERVALS: readonly GrowwInterval[] = [1, 5, 15, 30, 60, 1440];
const isExchange = (v: unknown): v is GrowwExchange => v === 'NSE' || v === 'BSE';
const isInterval = (v: unknown): v is GrowwInterval => typeof v === 'number' && (ALLOWED_INTERVALS as readonly number[]).includes(v);

function errFor(e: unknown): Response {
  if (e instanceof GrowwStocksError) {
    const code = e.kind;
    const status = code === 'rate_limited' ? 429 : code === 'restricted' ? 403 : code === 'not_found' ? 404 : 502;
    return respond({ status: 'unavailable', code, message: e.message }, status);
  }
  return respond({ status: 'unavailable', code: 'unavailable', message: e instanceof Error ? e.message : 'Groww stocks unavailable.' }, 502);
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405);
  const auth = await authenticateOptional(req, corsHeaders);
  if (auth.error) return auth.error;
  const rateKey = auth.userId ?? anonRateKey(req);
  const limit = await rateLimitCheck({ scope: 'groww-stocks', key: rateKey, max: 60, windowSeconds: 60 });
  if (!limit.allowed) return respond({ error: 'Too many stock requests. Wait a moment.' }, 429);

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; }
  catch { return respond({ error: 'Invalid JSON body.' }, 400); }
  const action = typeof body.action === 'string' ? body.action : '';

  try {
    if (action === 'quote') {
      const symbol = typeof body.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
      if (!/^[A-Z0-9&-]{1,20}$/.test(symbol)) return respond({ error: 'Invalid symbol.' }, 400);
      const exchange: GrowwExchange = isExchange(body.exchange) ? body.exchange : 'NSE';
      return respond({ status: 'available', quote: await fetchGrowwStockQuote(symbol, exchange) });
    }

    if (action === 'quotes') {
      const list = Array.isArray(body.symbols) ? body.symbols.filter(s => typeof s === 'string') as string[] : [];
      if (!list.length || list.length > 50) return respond({ error: 'symbols must be 1–50 strings.' }, 400);
      const exchange: GrowwExchange = isExchange(body.exchange) ? body.exchange : 'NSE';
      const quotes = await fetchGrowwStockQuotes(list, exchange);
      // Emit as object keyed by symbol — lets callers look up O(1).
      const out: Record<string, unknown> = {};
      for (const [k, v] of quotes) out[k] = v;
      return respond({ status: 'available', quotes: out, missing: list.map(s => s.toUpperCase()).filter(s => !quotes.has(s)) });
    }

    if (action === 'chart') {
      // ZeroStake-equivalent chart proxy:
      //   1. If GROWW_SESSION_COOKIE (or _BEARER / _X_API_KEY) is set, call
      //      Groww's chart service directly with the credential — same
      //      mechanism ZeroStake's super.zerostake.in/v1/history uses.
      //      Accurate, intraday, matches a signed-in Groww tab.
      //   2. Otherwise fall through to the unauthenticated path:
      //      - NSE/BSE cash: Groww charting_service v4 (works anon)
      //      - MCX commodity: Groww commodity_fo v2 (returns [] anon);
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

      const auth = probeGrowwAuth();
      if (auth.hasCredential) {
        // Try the authenticated path first — this is what makes the chart
        // match a signed-in Groww tab / ZeroStake Pro.
        const segment: 'CASH' | 'FNO' | 'COMMODITY' = rawExch === 'MCX'
          ? 'COMMODITY'
          : /FUT$|CE$|PE$/.test(symbol)
            ? 'FNO'
            : 'CASH';
        const authed = await fetchAuthenticatedGrowwChart({
          exchange: rawExch,
          segment,
          symbol,
          intervalInMinutes: intervalInMinutes as 1 | 5 | 15 | 30 | 60 | 1440,
          startTimeInMillis,
          endTimeInMillis,
          timeoutMs: 15_000,
        });
        if (authed && authed.candles?.length) {
          return respond({ status: 'available', source: 'groww-auth', via: auth.via, symbol, exchange: rawExch, intervalInMinutes, ...authed });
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
          timeoutMs: 15_000,
        });
        return respond({ status: 'available', source: 'groww-anon', symbol, exchange: 'MCX', intervalInMinutes, ...chart });
      }
      const chart = await fetchGrowwStockChart(symbol, { intervalInMinutes, startTimeInMillis, endTimeInMillis, exchange: rawExch });
      return respond({ status: 'available', source: 'groww-anon', symbol, exchange: rawExch, intervalInMinutes, ...chart });
    }

    // Diagnostic — the client can check whether chart auth is live without
    // guessing from empty payloads.
    if (action === 'chart-auth-probe') {
      return respond({ status: 'available', probe: probeGrowwAuth() });
    }

    if (action === 'company') {
      let searchId = typeof body.searchId === 'string' ? body.searchId.trim() : '';
      if (!searchId && typeof body.ticker === 'string') {
        const resolved = await resolveGrowwSearchId(body.ticker.trim().toUpperCase());
        if (!resolved) return respond({ status: 'unavailable', code: 'not_found', message: `No Groww company for ${body.ticker}.` }, 404);
        searchId = resolved;
      }
      if (!searchId) return respond({ error: 'Pass searchId or ticker.' }, 400);
      const details = await fetchGrowwCompanyDetails(searchId);
      if (!details) return respond({ status: 'unavailable', code: 'not_found', message: `No company payload for ${searchId}.` }, 404);
      return respond({ status: 'available', company: details });
    }

    if (action === 'search') {
      const query = typeof body.query === 'string' ? body.query.trim() : '';
      if (!query) return respond({ error: 'query is required.' }, 400);
      const n = Number(body.limit);
      const lim = Number.isFinite(n) && n > 0 ? Math.min(25, Math.floor(n)) : 10;
      return respond({ status: 'available', hits: await searchGroww(query, lim) });
    }

    return respond({ error: `Unknown action "${action}". Use quote | quotes | chart | company | search.` }, 400);
  } catch (e) {
    console.error('[groww-stocks] failed', e instanceof Error ? e.message : e);
    return errFor(e);
  }
});

// Authenticated upstream chart proxy — the exact mechanism ZeroStake's APK uses
// to get accurate MCX / F&O historical candles.
//
// Discovered via REA on libapp.so (v1.0.123):
//   1. ZeroStake issues Bearer tokens via fx.zerostake.in/tkn (anon-ok).
//   2. Their super.zerostake.in/v1/history endpoint accepts the Bearer and
//      PROXIES to the upstream authenticated chart API with a upstream session
//      cookie their server holds.
//   3. the upstream public commodity_fo chart endpoint returns `candles: []` for
//      unauthenticated callers; with the session cookie it returns the full
//      intraday / daily history the APK renders.
//
// We replicate the same pattern. Any of the following env vars, if set on
// the Supabase project, let this helper call upstream as a signed-in user:
//
//   UPSTREAM_SESSION_COOKIE   The full `document.cookie` string from a signed-in
//                          the upstream tab. The most important sub-keys are
//                          `__cf_bm`, `__stripe_mid`, and the upstream-specific
//                          auth cookies (`access_token`, `g_id`, etc.) —
//                          paste the whole string, we send it verbatim.
//   UPSTREAM_AUTH_BEARER      Optional: a long-lived upstream API Bearer token if
//                          the user has one via a broker-connect integration.
//   UPSTREAM_X_API_KEY        Optional: the upstream partner API key if arranged.
//
// Without any credential set, callers fall back to our Yahoo-based pipeline
// (unchanged behaviour).

import { upstreamBase, upstreamCredential, upstreamHeaders } from '../upstream/config.ts';

export interface AuthChartRequest {
  /** 'NSE' | 'BSE' for cash / FNO equities, 'MCX' for commodities. */
  exchange: 'NSE' | 'BSE' | 'MCX';
  /** CASH for equities/indices, FNO for stock futures/options, COMMODITY for MCX. */
  segment: 'CASH' | 'FNO' | 'COMMODITY';
  /** Symbol for CASH, contract id (NIFTY26DECFUT, MCX_GOLD04DEC26FUT) for FNO/COMMODITY. */
  symbol: string;
  intervalInMinutes: 1 | 5 | 15 | 30 | 60 | 1440;
  startTimeInMillis: number;
  endTimeInMillis: number;
  timeoutMs?: number;
}

export interface AuthChartResponse {
  candles: Array<[number, number, number, number, number, number | null]>;
  startTimeEpochInMillis?: number;
  changeValue?: number | null;
  changePerc?: number | null;
  closingPrice?: number | null;
}

export interface ChartAuthProbe {
  hasCredential: boolean;
  via: 'cookie' | 'bearer' | 'api-key' | 'none';
  note: string;
}


export function probeChartAuth(): ChartAuthProbe {
  if (upstreamCredential('SESSION_COOKIE')) return { hasCredential: true, via: 'cookie', note: 'Using UPSTREAM_SESSION_COOKIE' };
  if (upstreamCredential('AUTH_BEARER')) return { hasCredential: true, via: 'bearer', note: 'Using UPSTREAM_AUTH_BEARER' };
  if (upstreamCredential('X_API_KEY')) return { hasCredential: true, via: 'api-key', note: 'Using UPSTREAM_X_API_KEY' };
  return {
    hasCredential: false,
    via: 'none',
    note: 'No upstream credential set — MCX/FNO charts will fall back to Yahoo continuous futures.',
  };
}

export function chartAuthHeaders(): Record<string, string> {
  return authHeaders();
}

function authHeaders(): Record<string, string> {
  const h: Record<string, string> = { ...upstreamHeaders() };
  const cookie = upstreamCredential('SESSION_COOKIE');
  if (cookie) h.Cookie = cookie;
  const bearer = upstreamCredential('AUTH_BEARER');
  if (bearer) h.Authorization = `Bearer ${bearer}`;
  const apiKey = upstreamCredential('X_API_KEY');
  if (apiKey) h['x-api-key'] = apiKey;
  // x-checksum-id is a per-session UUID the upstream web issues on login and
  // echoes on every private call. The commodity chart endpoint ignores
  // calls without it. Set UPSTREAM_CHECKSUM_ID to the value DevTools shows.
  const checksumId = upstreamCredential('CHECKSUM_ID');
  if (checksumId) h['x-checksum-id'] = checksumId;
  return h;
}

function chartPath(symbol: string, exchange: 'NSE' | 'BSE' | 'MCX', segment: 'CASH' | 'FNO' | 'COMMODITY'): string {
  if (segment === 'CASH') {
    return `/v1/api/charting_service/v4/chart/exchange/${exchange}/segment/CASH/${encodeURIComponent(symbol)}`;
  }
  if (segment === 'FNO') {
    return `/v1/api/stocks_fo_data/v4/charting_service/chart/exchange/${exchange}/segment/FNO/${encodeURIComponent(symbol)}`;
  }
  // COMMODITY — Upstream chart endpoint keys on the numeric token (e.g. 495213
  // for MCX_GOLD04DEC26FUT), NOT on the contract id. Pass the pre-resolved
  // token here; the caller handles the lookup.
  return `/v1/api/commodity_fo/charting_service/v2/chart/exchange/MCX/segment/COMMODITY/${encodeURIComponent(symbol)}`;
}

// MCX-only: look up the numeric token Upstream chart endpoint needs from the
// contract id (MCX_GOLD04DEC26FUT → 495213). This hits the public
// /commodity_fo/v1/product/searchId/{searchId} endpoint which works anon,
// so no credential is burned on the lookup. Cached per-token for the
// life of the edge instance.
const tokenCache = new Map<string, string>();

async function resolveCommodityToken(contractId: string, timeoutMs = 8000): Promise<string | null> {
  const key = contractId.toUpperCase();
  const cached = tokenCache.get(key);
  if (cached) return cached;
  const searchId = key.toLowerCase();
  const url = `${upstreamBase()}/v1/api/commodity_fo/v1/product/searchId/${encodeURIComponent(searchId)}`;
  try {
    const res = await fetch(url, { headers: upstreamHeaders(), signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const body = await res.json() as { contractDetails?: { token?: number | string } };
    const token = body?.contractDetails?.token;
    if (token == null) return null;
    const asString = String(token);
    tokenCache.set(key, asString);
    return asString;
  } catch {
    return null;
  }
}

/** Generic contract-id resolver — asks the upstream's own search API for the
 *  canonical id of the given {symbol, kind, expiry, strike?, side?}.
 *  Handles the many format variants (NSE monthly FUT, BSE SENSEX weekly
 *  D03-style, MCX contract ids, option strikes, etc.) without the client
 *  having to know any of them. Cached per-key for the edge instance life. */
const searchIdCache = new Map<string, string>();

export async function resolveContractIdViaSearch(opts: {
  symbol: string;
  kind: 'futures' | 'options';
  expiry: string; // ISO yyyy-mm-dd
  strike?: number;
  side?: 'CE' | 'PE';
  exchange: 'NSE' | 'BSE' | 'MCX';
  timeoutMs?: number;
}): Promise<string | null> {
  const key = `${opts.exchange}|${opts.symbol}|${opts.kind}|${opts.expiry}|${opts.strike ?? ''}|${opts.side ?? ''}`;
  const cached = searchIdCache.get(key);
  if (cached) return cached;

  // Build a search query the upstream's own search understands — e.g. "GOLD 04 Dec Fut",
  // "SENSEX 03 Dec 84000 CE", "NIFTY 29 Dec Fut".
  const [y, m, d] = opts.expiry.split('-');
  const mmm = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(m) - 1];
  const dayLabel = `${Number(d)} ${mmm}`;
  const query = opts.kind === 'futures'
    ? `${opts.symbol} ${dayLabel} Fut`
    : `${opts.symbol} ${dayLabel} ${opts.strike} ${opts.side === 'CE' ? 'Call' : 'Put'}`;

  const url = `${upstreamBase()}/v1/api/search/v3/query/global_v2/st_query_global_v3?from=0&is_us_stocks=0&query=${encodeURIComponent(query)}`;
  try {
    const res = await fetch(url, { headers: upstreamHeaders(), signal: AbortSignal.timeout(opts.timeoutMs ?? 8000) });
    if (!res.ok) return null;
    const body = await res.json() as { data?: { content?: Array<{ id?: string; title?: string; exchange?: string; entity_type?: string }> } };
    const hits = body?.data?.content ?? [];
    const wantType = opts.kind === 'futures' ? 'Future' : 'Option';
    // Keep hits that match exchange (when one is present) and whose title
    // starts with the symbol — prevents picking up derivatives of a related
    // underlying (e.g. NIFTY vs NIFTYNXT50).
    // Filter by id prefix — the most reliable discriminator. The id grammar
    // always starts with the underlying code: MCX_GOLD… vs MCX_GOLDM…,
    // NIFTY… vs NIFTYNXT50…, etc. Match on id start plus a non-letter
    // boundary so GOLD never matches GOLDM.
    const idPrefix = opts.exchange === 'MCX' ? `MCX_${opts.symbol}` : opts.symbol;
    const idRe = new RegExp(`^${idPrefix}(?![A-Z])`);
    const strikeRe = opts.strike != null ? new RegExp(`(^|[^0-9])${opts.strike}(?:${opts.side}|FUT|$)`) : null;
    const sideSuffix = opts.side ? opts.side : (opts.kind === 'futures' ? 'FUT' : '');
    const matches = hits.filter(h =>
      h.id &&
      idRe.test(h.id.toUpperCase()) &&
      (!sideSuffix || h.id.toUpperCase().endsWith(sideSuffix)) &&
      (!strikeRe || strikeRe.test(h.id.toUpperCase()))
    );
    // Among matches, prefer the one whose title mentions the exact day we
    // asked for (the upstream monthly expiry day is unpredictable, so we accept
    // whatever upstream returns when day match fails).
    const dayRe = new RegExp(`\\b${Number(d)}\\s+${mmm}\\b`, 'i');
    const exact = matches.find(h => dayRe.test(h.title ?? ''));
    const best = exact ?? matches[0];
    const id = best?.id;
    if (!id) return null;
    searchIdCache.set(key, id);
    return id;
  } catch {
    return null;
  }
}

/**
 * Calls Upstream chart service with whatever credential is configured on the
 * Supabase project. Returns the raw candle payload upstream sends — the caller
 * decides whether to normalise or fall back when candles is empty.
 *
 * Returns `null` when the server refuses or returns a non-200: the caller
 * should then fall back to Yahoo. upstream returning `candles: []` with a 200
 * is also treated as "no data" by the caller, because that's what it means
 * when the cookie isn't valid for the requested range.
 */
export interface AuthChartRawResult {
  url: string;
  status: number | null;
  ok: boolean;
  errorMessage?: string;
  bodyPreview?: string;
  candleCount?: number;
}

/** Diagnostic: calls upstream with the configured credential and returns the raw
 *  status/body preview so we can see exactly what upstream is saying — much more
 *  useful than the silent `null` return when tracing why auth is "set but no
 *  candles". Keeps cookie/bearer out of the response. */
export async function diagnoseAuthenticatedChart(req: AuthChartRequest): Promise<AuthChartRawResult> {
  const qs = new URLSearchParams({
    intervalInMinutes: String(req.intervalInMinutes),
    startTimeInMillis: String(req.startTimeInMillis),
    endTimeInMillis: String(req.endTimeInMillis),
  });
  // MCX chart service rejects contract ids and only takes the numeric token.
  let chartSymbol = req.symbol;
  if (req.segment === 'COMMODITY') {
    const token = await resolveCommodityToken(req.symbol);
    if (token) chartSymbol = token;
  }
  const url = `${upstreamBase()}${chartPath(chartSymbol, req.exchange, req.segment)}?${qs}`;
  const timeoutMs = req.timeoutMs ?? 15000;
  let res: Response;
  try {
    res = await fetch(url, { headers: authHeaders(), signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    return { url, status: null, ok: false, errorMessage: e instanceof Error ? e.message : String(e) };
  }
  const text = await res.text();
  const preview = text.slice(0, 400);
  let count: number | undefined;
  try {
    const parsed = JSON.parse(text);
    if (parsed && Array.isArray(parsed.candles)) count = parsed.candles.length;
  } catch { /* preview carries the body */ }
  return { url, status: res.status, ok: res.ok, bodyPreview: preview, candleCount: count };
}

export async function fetchAuthenticatedChart(req: AuthChartRequest): Promise<AuthChartResponse | null> {
  const qs = new URLSearchParams({
    intervalInMinutes: String(req.intervalInMinutes),
    startTimeInMillis: String(req.startTimeInMillis),
    endTimeInMillis: String(req.endTimeInMillis),
  });
  let chartSymbol = req.symbol;
  if (req.segment === 'COMMODITY') {
    const token = await resolveCommodityToken(req.symbol);
    if (token) chartSymbol = token;
  }
  const url = `${upstreamBase()}${chartPath(chartSymbol, req.exchange, req.segment)}?${qs}`;
  const timeoutMs = req.timeoutMs ?? 15000;
  let res: Response;
  try {
    res = await fetch(url, { headers: authHeaders(), signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    console.error('[chartAuth] fetch threw:', e instanceof Error ? e.message : e);
    return null;
  }
  if (!res.ok) {
    console.warn('[chartAuth] non-200', res.status, 'for', req.symbol);
    return null;
  }
  const text = await res.text();
  try {
    return JSON.parse(text) as AuthChartResponse;
  } catch {
    console.warn('[chartAuth] non-JSON body');
    return null;
  }
}

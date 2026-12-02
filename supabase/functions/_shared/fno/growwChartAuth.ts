// Authenticated Groww chart proxy — the exact mechanism ZeroStake's APK uses
// to get accurate MCX / F&O historical candles.
//
// Discovered via REA on libapp.so (v1.0.123):
//   1. ZeroStake issues Bearer tokens via fx.zerostake.in/tkn (anon-ok).
//   2. Their super.zerostake.in/v1/history endpoint accepts the Bearer and
//      PROXIES to Groww's authenticated chart API with a Groww session
//      cookie their server holds.
//   3. Groww's public commodity_fo chart endpoint returns `candles: []` for
//      unauthenticated callers; with the session cookie it returns the full
//      intraday / daily history the APK renders.
//
// We replicate the same pattern. Any of the following env vars, if set on
// the Supabase project, let this helper call Groww as a signed-in user:
//
//   GROWW_SESSION_COOKIE   The full `document.cookie` string from a signed-in
//                          groww.in tab. The most important sub-keys are
//                          `__cf_bm`, `__stripe_mid`, and the Groww-specific
//                          auth cookies (`access_token`, `g_id`, etc.) —
//                          paste the whole string, we send it verbatim.
//   GROWW_AUTH_BEARER      Optional: a long-lived Groww API Bearer token if
//                          the user has one via a broker-connect integration.
//   GROWW_X_API_KEY        Optional: Groww's partner API key if arranged.
//
// Without any credential set, callers fall back to our Yahoo-based pipeline
// (unchanged behaviour).

export interface GrowwAuthChartRequest {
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

export interface GrowwAuthChartResponse {
  candles: Array<[number, number, number, number, number, number | null]>;
  startTimeEpochInMillis?: number;
  changeValue?: number | null;
  changePerc?: number | null;
  closingPrice?: number | null;
}

export interface GrowwAuthProbe {
  hasCredential: boolean;
  via: 'cookie' | 'bearer' | 'api-key' | 'none';
  note: string;
}

const BASE = 'https://groww.in';
const ORIGIN_HEADERS: Record<string, string> = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'en-US,en;q=0.9',
  'x-app-id': 'growwWeb',
  Origin: 'https://groww.in',
  Referer: 'https://groww.in/',
};

export function probeGrowwAuth(): GrowwAuthProbe {
  const cookie = Deno.env.get('GROWW_SESSION_COOKIE')?.trim();
  if (cookie) return { hasCredential: true, via: 'cookie', note: 'Using GROWW_SESSION_COOKIE' };
  const bearer = Deno.env.get('GROWW_AUTH_BEARER')?.trim();
  if (bearer) return { hasCredential: true, via: 'bearer', note: 'Using GROWW_AUTH_BEARER' };
  const apiKey = Deno.env.get('GROWW_X_API_KEY')?.trim();
  if (apiKey) return { hasCredential: true, via: 'api-key', note: 'Using GROWW_X_API_KEY' };
  return {
    hasCredential: false,
    via: 'none',
    note: 'No Groww credential set — MCX/FNO charts will fall back to Yahoo continuous futures.',
  };
}

export function growwAuthHeaders(): Record<string, string> {
  return authHeaders();
}

function authHeaders(): Record<string, string> {
  const h: Record<string, string> = { ...ORIGIN_HEADERS };
  const cookie = Deno.env.get('GROWW_SESSION_COOKIE')?.trim();
  if (cookie) h.Cookie = cookie;
  const bearer = Deno.env.get('GROWW_AUTH_BEARER')?.trim();
  if (bearer) h.Authorization = `Bearer ${bearer}`;
  const apiKey = Deno.env.get('GROWW_X_API_KEY')?.trim();
  if (apiKey) h['x-api-key'] = apiKey;
  // x-checksum-id is a per-session UUID Groww's web issues on login and
  // echoes on every private call. The commodity chart endpoint ignores
  // calls without it. Set GROWW_CHECKSUM_ID to the value DevTools shows.
  const checksumId = Deno.env.get('GROWW_CHECKSUM_ID')?.trim();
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
  // COMMODITY — Groww's chart endpoint keys on the numeric token (e.g. 495213
  // for MCX_GOLD04DEC26FUT), NOT on the contract id. Pass the pre-resolved
  // token here; the caller handles the lookup.
  return `/v1/api/commodity_fo/charting_service/v2/chart/exchange/MCX/segment/COMMODITY/${encodeURIComponent(symbol)}`;
}

// MCX-only: look up the numeric token Groww's chart endpoint needs from the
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
  const url = `${BASE}/v1/api/commodity_fo/v1/product/searchId/${encodeURIComponent(searchId)}`;
  try {
    const res = await fetch(url, { headers: ORIGIN_HEADERS, signal: AbortSignal.timeout(timeoutMs) });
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

/** Generic contract-id resolver — asks Groww's own search API for the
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

  // Build a search query Groww's own search understands — e.g. "GOLD 04 Dec Fut",
  // "SENSEX 03 Dec 84000 CE", "NIFTY 29 Dec Fut".
  const [y, m, d] = opts.expiry.split('-');
  const mmm = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(m) - 1];
  const dayLabel = `${Number(d)} ${mmm}`;
  const query = opts.kind === 'futures'
    ? `${opts.symbol} ${dayLabel} Fut`
    : `${opts.symbol} ${dayLabel} ${opts.strike} ${opts.side === 'CE' ? 'Call' : 'Put'}`;

  const url = `${BASE}/v1/api/search/v3/query/global_v2/st_query_global_v3?from=0&is_us_stocks=0&query=${encodeURIComponent(query)}`;
  try {
    const res = await fetch(url, { headers: ORIGIN_HEADERS, signal: AbortSignal.timeout(opts.timeoutMs ?? 8000) });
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
    // asked for (Groww's monthly expiry day is unpredictable, so we accept
    // whatever Groww returns when day match fails).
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
 * Calls Groww's chart service with whatever credential is configured on the
 * Supabase project. Returns the raw candle payload Groww sends — the caller
 * decides whether to normalise or fall back when candles is empty.
 *
 * Returns `null` when the server refuses or returns a non-200: the caller
 * should then fall back to Yahoo. Groww returning `candles: []` with a 200
 * is also treated as "no data" by the caller, because that's what it means
 * when the cookie isn't valid for the requested range.
 */
export interface GrowwAuthRawResult {
  url: string;
  status: number | null;
  ok: boolean;
  errorMessage?: string;
  bodyPreview?: string;
  candleCount?: number;
}

/** Diagnostic: calls Groww with the configured credential and returns the raw
 *  status/body preview so we can see exactly what Groww is saying — much more
 *  useful than the silent `null` return when tracing why auth is "set but no
 *  candles". Keeps cookie/bearer out of the response. */
export async function diagnoseAuthenticatedGrowwChart(req: GrowwAuthChartRequest): Promise<GrowwAuthRawResult> {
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
  const url = `${BASE}${chartPath(chartSymbol, req.exchange, req.segment)}?${qs}`;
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

export async function fetchAuthenticatedGrowwChart(req: GrowwAuthChartRequest): Promise<GrowwAuthChartResponse | null> {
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
  const url = `${BASE}${chartPath(chartSymbol, req.exchange, req.segment)}?${qs}`;
  const timeoutMs = req.timeoutMs ?? 15000;
  let res: Response;
  try {
    res = await fetch(url, { headers: authHeaders(), signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    console.error('[growwChartAuth] fetch threw:', e instanceof Error ? e.message : e);
    return null;
  }
  if (!res.ok) {
    console.warn('[growwChartAuth] non-200', res.status, 'for', req.symbol);
    return null;
  }
  const text = await res.text();
  try {
    return JSON.parse(text) as GrowwAuthChartResponse;
  } catch {
    console.warn('[growwChartAuth] non-JSON body');
    return null;
  }
}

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

function authHeaders(): Record<string, string> {
  const h: Record<string, string> = { ...ORIGIN_HEADERS };
  const cookie = Deno.env.get('GROWW_SESSION_COOKIE')?.trim();
  if (cookie) h.Cookie = cookie;
  const bearer = Deno.env.get('GROWW_AUTH_BEARER')?.trim();
  if (bearer) h.Authorization = `Bearer ${bearer}`;
  const apiKey = Deno.env.get('GROWW_X_API_KEY')?.trim();
  if (apiKey) h['x-api-key'] = apiKey;
  return h;
}

function chartPath(req: GrowwAuthChartRequest): string {
  if (req.segment === 'CASH') {
    return `/v1/api/charting_service/v4/chart/exchange/${req.exchange}/segment/CASH/${encodeURIComponent(req.symbol)}`;
  }
  if (req.segment === 'FNO') {
    return `/v1/api/stocks_fo_data/v4/charting_service/chart/exchange/${req.exchange}/segment/FNO/${encodeURIComponent(req.symbol)}`;
  }
  // COMMODITY
  return `/v1/api/commodity_fo/charting_service/v2/chart/exchange/MCX/segment/COMMODITY/${encodeURIComponent(req.symbol)}`;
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
export async function fetchAuthenticatedGrowwChart(req: GrowwAuthChartRequest): Promise<GrowwAuthChartResponse | null> {
  const qs = new URLSearchParams({
    intervalInMinutes: String(req.intervalInMinutes),
    startTimeInMillis: String(req.startTimeInMillis),
    endTimeInMillis: String(req.endTimeInMillis),
  });
  const url = `${BASE}${chartPath(req)}?${qs}`;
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

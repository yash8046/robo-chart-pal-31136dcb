// Cloudflare Worker proxy for the app's market-data calls.
//
// Mirrors ZeroStake's `fx.zerostake.in` pattern: the mobile app only talks to
// `api.<your-domain>`; neither the Supabase project URL nor the upstream data
// provider appears in the request URL or response headers the device sees.
//
// Routes:
//   POST /market/quote     → Supabase function `market-data` (action quote)
//   POST /market/depth     → `market-data` (action depth)
//   POST /market/chart     → `market-data` (action chart)
//   POST /market/company   → `market-data` (action company)
//   POST /market/search    → `market-data` (action search)
//   POST /market/quotes    → `market-data` (action quotes)
//   POST /market/indices   → `market-data` (action indices — ZeroStake-style batch)
//   POST /live             → `fno-live` (operation quote/option-chain/futures/expiries/underlyings)
//   POST /chain            → `fno-live` (alias; back-compat)
//   POST /margin           → `fno-margin`
//   POST /span-margin      → `fno-span-margin`
//   GET  /stream (Upgrade: websocket) → wss `fno-stream`
//   OPTIONS /*             → CORS preflight
//
// Anything else returns 404. Supabase subdomain and anon key never travel to
// the client — they live in Worker secrets.

interface Env {
  SUPABASE_FUNCTIONS_BASE: string; // https://<project-ref>.supabase.co/functions/v1
  SUPABASE_ANON_KEY: string;
  ALLOWED_ORIGIN?: string;         // restrict CORS; defaults to '*' for native apps
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

function corsHeaders(env: Env): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN ?? '*',
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    // x-app-* headers go to version-check; x-cron-secret is service-only but
    // listed for completeness. Keep this list wide so the Worker never
    // narrows the device's CORS envelope below what Supabase itself allows.
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey, x-app-version, x-app-build, x-app-platform, x-app-env, x-client-info, prefer, range',
    'Access-Control-Max-Age': '86400',
  };
}

interface Route {
  // The Supabase edge function to invoke.
  fn: 'market-data' | 'fno-live' | 'fno-margin' | 'fno-span-margin';
  // When the client path is a short verb, we inject `action` into the body.
  action?: string;
}

const ROUTES: Record<string, Route> = {
  '/market/quote':   { fn: 'market-data', action: 'quote' },
  '/market/quotes':  { fn: 'market-data', action: 'quotes' },
  '/market/indices': { fn: 'market-data', action: 'indices' },
  '/market/depth':   { fn: 'market-data', action: 'depth' },
  '/market/chart':   { fn: 'market-data', action: 'chart' },
  '/market/company': { fn: 'market-data', action: 'company' },
  '/market/search':  { fn: 'market-data', action: 'search' },
  '/live':           { fn: 'fno-live' },
  '/chain':          { fn: 'fno-live' },
  '/margin':         { fn: 'fno-margin' },
  '/span-margin':    { fn: 'fno-span-margin' },
};

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const cors = corsHeaders(env);

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    // WebSocket upgrade for `/stream` → Supabase `fno-stream`. Cloudflare
    // Workers proxy WS by calling fetch() with the original Request and an
    // https:// upstream URL; the runtime negotiates the socket pair. The
    // anon key rides as a query parameter because browsers can't set custom
    // request headers on `new WebSocket()`, and Supabase Edge Functions
    // accept `apikey` via URL.
    if (url.pathname === '/stream') {
      if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return new Response(JSON.stringify({ error: 'Expected WebSocket upgrade.' }), { status: 400, headers: { ...cors, ...JSON_HEADERS } });
      }
      if (!env.SUPABASE_FUNCTIONS_BASE || !env.SUPABASE_ANON_KEY) {
        return new Response(JSON.stringify({ error: 'Proxy not configured.' }), { status: 500, headers: { ...cors, ...JSON_HEADERS } });
      }
      const httpsBase = env.SUPABASE_FUNCTIONS_BASE.replace(/\/$/, '');
      // Forward the user's ?access_token= through to Supabase so the edge
      // function can resolve their plan (browser WebSocket API can't set
      // custom headers on the handshake, so auth has to ride in the URL).
      const accessToken = url.searchParams.get('access_token');
      const query = new URLSearchParams();
      query.set('apikey', env.SUPABASE_ANON_KEY);
      if (accessToken && accessToken.length > 20) query.set('access_token', accessToken);
      const upstreamUrl = `${httpsBase}/fno-stream?${query.toString()}`;
      return fetch(upstreamUrl, req);
    }

    // Universal /fn/<name> catch-all: any Supabase Edge Function in the
    // project can be reached as POST https://api.algoinsight.in/fn/<name>.
    // This replaces every direct oeizvgtxbhpjleqisiee.supabase.co/functions/v1
    // call from the frontend's fetch interceptor, so the Supabase subdomain
    // never appears in the installed bundle. The device's Authorization
    // header (user JWT, where present) is forwarded verbatim; apikey comes
    // from the Worker's own secret.
    const fnMatch = /^\/fn\/([a-z0-9][a-z0-9_-]{0,63})$/i.exec(url.pathname);
    if (fnMatch) {
      if (!env.SUPABASE_FUNCTIONS_BASE || !env.SUPABASE_ANON_KEY) {
        return new Response(JSON.stringify({ error: 'Proxy not configured.' }), { status: 500, headers: { ...cors, ...JSON_HEADERS } });
      }
      if (req.method !== 'POST') return new Response(JSON.stringify({ error: 'Method not allowed.' }), { status: 405, headers: { ...cors, ...JSON_HEADERS } });
      const upstream = `${env.SUPABASE_FUNCTIONS_BASE.replace(/\/$/, '')}/${fnMatch[1]}`;
      const headers = new Headers();
      headers.set('Content-Type', req.headers.get('Content-Type') ?? 'application/json');
      headers.set('apikey', env.SUPABASE_ANON_KEY);
      const incomingAuth = req.headers.get('Authorization');
      headers.set('Authorization', incomingAuth ?? `Bearer ${env.SUPABASE_ANON_KEY}`);
      // Forward version headers so the server can still rev-gate.
      for (const h of ['x-app-version', 'x-app-build', 'x-app-platform', 'x-app-env', 'x-client-info']) {
        const v = req.headers.get(h);
        if (v) headers.set(h, v);
      }
      const bodyText = await req.text();
      const fwd = await fetch(upstream, { method: 'POST', headers, body: bodyText || undefined });
      const text = await fwd.text();
      const outHeaders: Record<string, string> = {
        ...cors,
        'Content-Type': fwd.headers.get('content-type') ?? 'application/json',
        'Cache-Control': 'no-store',
      };
      const retryAfter = fwd.headers.get('retry-after');
      if (retryAfter) outHeaders['Retry-After'] = retryAfter;
      return new Response(text, { status: fwd.status, headers: outHeaders });
    }

    const route = ROUTES[url.pathname];
    if (!route) return new Response(JSON.stringify({ error: 'Not found.' }), { status: 404, headers: { ...cors, ...JSON_HEADERS } });
    if (req.method !== 'POST') return new Response(JSON.stringify({ error: 'Method not allowed.' }), { status: 405, headers: { ...cors, ...JSON_HEADERS } });

    if (!env.SUPABASE_FUNCTIONS_BASE || !env.SUPABASE_ANON_KEY) {
      return new Response(JSON.stringify({ error: 'Proxy not configured.' }), { status: 500, headers: { ...cors, ...JSON_HEADERS } });
    }

    // Parse body so we can inject action; swallow malformed JSON into a 400.
    let body: Record<string, unknown> = {};
    const raw = await req.text();
    if (raw) {
      try { body = JSON.parse(raw) as Record<string, unknown>; }
      catch { return new Response(JSON.stringify({ error: 'Invalid JSON.' }), { status: 400, headers: { ...cors, ...JSON_HEADERS } }); }
    }
    if (route.action && !body.action) body.action = route.action;

    // Edge-cache idempotent market reads. These are the hot endpoints
    // the ticker + watchlist + detail pages hit on every refresh; the
    // same symbol basket is requested by many users at once, so one
    // Worker PoP can collapse N requests into 1 Supabase hit.
    //
    // Cached for EVERY caller — the listed actions return the same
    // payload regardless of who asks (quotes + indices are plain
    // market data, not personalised). An earlier version of this file
    // bypassed the cache when an Authorization header was present,
    // but the Supabase JS client always sends `Authorization: Bearer
    // <anon_key>` on every request so the check hit on 99 % of real
    // traffic and the cache never did anything in prod. Fixed.
    //
    // Non-cached actions (anything that writes, or anything per-user
    // like `resolve-contract`) stay on the uncached path below.
    const CACHEABLE_MARKET_ACTIONS = new Set(['quote', 'quotes', 'indices', 'company', 'search']);
    const isCacheable = route.fn === 'market-data'
      && CACHEABLE_MARKET_ACTIONS.has(String(body.action ?? ''));
    let cacheKeyReq: Request | null = null;
    if (isCacheable) {
      // Workers cache only on GET; synthesize a cache-key URL that
      // encodes the POST body hash so identical calls match.
      const bodyKey = await sha256Hex(JSON.stringify(body));
      const keyUrl = new URL(url);
      keyUrl.pathname = `${url.pathname}/__cache`;
      keyUrl.search = `k=${bodyKey}`;
      cacheKeyReq = new Request(keyUrl.toString(), { method: 'GET' });
      const hit = await caches.default.match(cacheKeyReq);
      if (hit) {
        // Clone so subsequent hits aren't invalidated by body consumption.
        const h = new Headers(hit.headers);
        for (const [k, v] of Object.entries(cors)) h.set(k, v);
        h.set('X-Edge-Cache', 'HIT');
        return new Response(hit.body, { status: hit.status, headers: h });
      }
    }

    // Forward to Supabase. Strip the incoming Authorization and use our own
    // service-level anon key so the device never needs to know the key.
    const upstream = `${env.SUPABASE_FUNCTIONS_BASE.replace(/\/$/, '')}/${route.fn}`;
    const fwd = await fetch(upstream, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: env.SUPABASE_ANON_KEY,
        Authorization: req.headers.get('Authorization') ?? `Bearer ${env.SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify(body),
    });

    // Copy status + body; drop any hop-by-hop headers so the response looks
    // native to the Worker, not a proxied Supabase one.
    const text = await fwd.text();
    const outHeaders: Record<string, string> = {
      ...cors,
      'Content-Type': fwd.headers.get('content-type') ?? 'application/json',
    };
    if (isCacheable && fwd.status === 200 && cacheKeyReq) {
      // Short TTL that matches how fast the underlying market quote
      // can move. 5 s during market hours, 60 s off-hours — the
      // ticker still feels live while 1 Worker PoP absorbs the burst.
      const marketOpen = isLikelyMarketOpenNow();
      const maxAge = marketOpen ? 5 : 60;
      outHeaders['Cache-Control'] = `public, max-age=${maxAge}, s-maxage=${maxAge}`;
      outHeaders['X-Edge-Cache'] = 'MISS';
      const toCache = new Response(text, {
        status: fwd.status,
        headers: { ...outHeaders, 'Cache-Control': `public, max-age=${maxAge}, s-maxage=${maxAge}` },
      });
      // Fire-and-forget put; don't block the response on cache write.
      ctx.waitUntil(caches.default.put(cacheKeyReq, toCache.clone()));
      return new Response(text, { status: fwd.status, headers: outHeaders });
    }
    outHeaders['Cache-Control'] = 'no-store';
    return new Response(text, { status: fwd.status, headers: outHeaders });
  },
};

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Cheap client-side check: NSE open ≈ 09:15–15:30 IST, Mon–Fri. The
 *  Worker only uses this for TTL sizing, not for any trading decision,
 *  so holidays + half-days don't matter — a stale 60 s cached quote on
 *  a half-day costs nothing. */
function isLikelyMarketOpenNow(): boolean {
  const now = new Date();
  const ist = new Date(now.getTime() + (330 - now.getTimezoneOffset()) * 60_000);
  const dow = ist.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return mins >= (9 * 60 + 15) && mins <= (15 * 60 + 30);
}

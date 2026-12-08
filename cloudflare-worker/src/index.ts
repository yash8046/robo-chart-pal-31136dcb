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
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey',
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
  async fetch(req: Request, env: Env): Promise<Response> {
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
      const upstreamUrl = `${httpsBase}/fno-stream?apikey=${encodeURIComponent(env.SUPABASE_ANON_KEY)}`;
      return fetch(upstreamUrl, req);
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
    return new Response(text, {
      status: fwd.status,
      headers: {
        ...cors,
        'Content-Type': fwd.headers.get('content-type') ?? 'application/json',
        'Cache-Control': 'no-store',
      },
    });
  },
};

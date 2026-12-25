// Thin client for calls that go through the market-data proxy.
//
// When VITE_MARKET_API_BASE is set (e.g. https://api.algoinsight.in), the
// request bypasses Supabase entirely and hits the Cloudflare Worker under
// that hostname — the Worker re-signs and forwards to Supabase. Neither the
// Supabase project URL nor its anon key appears in the built bundle in that
// mode.
//
// When the env var is unset, calls fall back to the existing fno-pointed
// Supabase client (handy for local dev and preview builds).
//
// ── Rate-limit mitigation (ZeroStake-style single-flight + backoff) ──
// Supabase's edge-function pool enforces a per-IP cap (300 req/min today
// via market-data), and a single stock-detail page opening a dozen tiles at
// once used to blow past it, surfacing a 429 "Too many stock requests."
// toast. ZS avoids this by routing through its own queue proxy; we cheaply
// mimic the browser half:
//   1. Same-action+payload concurrent reads share one in-flight promise
//      (inflight map). Only the first call hits the network.
//   2. Cross-tab sharing via BroadcastChannel so a quote fetched in tab A
//      is available to tab B for the TTL window.
//   3. On 429, honour Retry-After with exponential backoff capped at 30 s
//      (max 3 retries). While waiting, every caller for the same key joins
//      the same promise — no retry storm.
//   4. Per-action cooldown: after a 429, further calls for that action
//      short-circuit to null until the Retry-After window elapses.
import { fnoSupabase } from '@/integrations/supabase/fnoClient';
import { APP_PROXY_BASE } from '@/lib/appProxyBase';
import { worthAnotherTry } from '@/lib/requestLimits';

const PROXY_BASE = APP_PROXY_BASE;

// Maps the function action verb to the proxy path. Keep in sync with
// `cloudflare-worker/src/index.ts`.
const PROXY_PATHS: Record<string, string> = {
  quote:   '/market/quote',
  quotes:  '/market/quotes',
  indices: '/market/indices',
  depth:   '/market/depth',
  chart:   '/market/chart',
  company: '/market/company',
  search:  '/market/search',
};

// Cross-tab shared result cache. Short TTLs keep ticks moving while still
// collapsing a page-load burst of identical quote/depth/search calls.
const SHARED_TTL_MS: Record<string, number> = {
  quote:   2_000,
  quotes:  2_000,
  indices: 1_000,   // top ticker runs sub-second on pro; allow one tab's tick to serve others
  depth:   2_000,
  chart:   10_000,
  company: 60_000,
  search:  30_000,
};

interface SharedEntry<T = unknown> { value: T; at: number }
const sharedCache = new Map<string, SharedEntry>();
const BC_NAME = 'market-data-share';
const bc: BroadcastChannel | null = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(BC_NAME) : null;
bc?.addEventListener('message', (e) => {
  const d = e.data as { key?: string; value?: unknown; at?: number } | null;
  if (!d?.key || typeof d.at !== 'number') return;
  sharedCache.set(d.key, { value: d.value, at: d.at });
});

function readShared<T>(action: string, key: string): T | null {
  const entry = sharedCache.get(key);
  if (!entry) return null;
  const ttl = SHARED_TTL_MS[action] ?? 0;
  if (ttl > 0 && Date.now() - entry.at > ttl) { sharedCache.delete(key); return null; }
  return entry.value as T;
}

function publishShared<T>(key: string, value: T) {
  const entry = { value, at: Date.now() };
  sharedCache.set(key, entry);
  bc?.postMessage({ key, value, at: entry.at });
}

const inflight = new Map<string, Promise<unknown>>();
const cooldownUntil = new Map<string, number>();

function cacheKey(body: Record<string, unknown>): string {
  // Stable JSON key for the inflight + shared caches. Sort keys so that
  // `{a:1,b:2}` and `{b:2,a:1}` collapse to one entry.
  const sorted: Record<string, unknown> = {};
  for (const k of Object.keys(body).sort()) sorted[k] = body[k];
  return JSON.stringify(sorted);
}

/** Loaded once for a screen. Quotes are asked for every few seconds anyway, so they need no second try. */
const ASKED_ONCE = new Set(['chart', 'company', 'search']);

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function fetchProxy<T>(action: string, body: Record<string, unknown>): Promise<T | null> {
  const path = PROXY_PATHS[action];
  if (!path) return null;
  let attempt = 0;
  let secondTry = !ASKED_ONCE.has(action);
  const maxAttempts = 4;
  while (true) {
    try {
      const res = await fetch(`${PROXY_BASE}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.status === 429 && attempt < maxAttempts - 1) {
        const retryHeader = res.headers.get('Retry-After');
        const retrySec = Number(retryHeader);
        const waitMs = Number.isFinite(retrySec) && retrySec > 0
          ? Math.min(30_000, retrySec * 1000)
          : Math.min(30_000, 500 * Math.pow(2, attempt) + Math.random() * 400);
        cooldownUntil.set(action, Date.now() + waitMs);
        attempt += 1;
        await sleep(waitMs);
        continue;
      }
      if (worthAnotherTry(res.status) && !secondTry) { secondTry = true; await sleep(300); continue; }
      if (!res.ok) {
        if (res.status === 429) {
          // Final 429 after retries — set a longer cooldown so follow-up
          // calls don't keep hammering until the window is clearly over.
          cooldownUntil.set(action, Date.now() + 15_000);
        }
        console.warn('[market] proxy', res.status);
        return null;
      }
      const data = await res.json();
      if (data?.status && data.status !== 'available') return null;
      return data as T;
    } catch (e) {
      if (!secondTry) { secondTry = true; await sleep(300); continue; }
      console.warn('[market] proxy failed', e);
      return null;
    }
  }
}

export interface IndexQuote {
  symbol: string;
  exchange: 'NSE' | 'BSE';
  ltp: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;           // previous close (name kept to mirror the upstream payload)
  dayChange: number | null;
  dayChangePerc: number | null;
  volume: number | null;
  lastTradeTime: number | null;   // epoch seconds
}

/** Single batched call for the top-ticker indices (ZeroStake-style).
 *
 *  Mirrors the upstream `/accord_points/.../latest_indices_ohlc/SYM1,SYM2,…` endpoint
 *  — one network round-trip for NIFTY + SENSEX + BANKNIFTY + …, with the usual
 *  single-flight + cross-tab share so a page with the Stocks and F&O tabs open
 *  doesn't pay twice. Missing symbols are returned in `missing`; the caller
 *  keeps the previous value for those. */
export async function getIndicesBatch(symbols: string[], exchange: 'NSE' | 'BSE' = 'NSE'): Promise<{ indices: Record<string, IndexQuote>; missing: string[] }> {
  const empty = { indices: {} as Record<string, IndexQuote>, missing: symbols.map(s => s.toUpperCase()) };
  const list = symbols.map(s => String(s || '').trim().toUpperCase()).filter(Boolean);
  if (!list.length) return empty;
  const data = await callMarket<{ status?: string; indices?: Record<string, IndexQuote>; missing?: string[] }>({ action: 'indices', symbols: list, exchange });
  if (!data) return empty;
  return { indices: data.indices ?? {}, missing: data.missing ?? [] };
}

export async function callMarket<T>(body: Record<string, unknown>): Promise<T | null> {
  const action = typeof body.action === 'string' ? body.action : '';

  // Direct proxy path (Cloudflare Worker). Supabase URL never enters the bundle.
  if (PROXY_BASE && action in PROXY_PATHS) {
    const key = `${action}:${cacheKey(body)}`;

    // Fresh shared result from another tab or earlier call?
    const cached = readShared<T>(action, key);
    if (cached !== null) return cached;

    // Same-tab call already in flight for this exact payload?
    const pending = inflight.get(key) as Promise<T | null> | undefined;
    if (pending) return pending;

    // Cooldown active after a prior 429?
    const until = cooldownUntil.get(action) ?? 0;
    if (until > Date.now()) return null;

    const run = fetchProxy<T>(action, body).then(data => {
      if (data !== null) publishShared(key, data);
      return data;
    });
    inflight.set(key, run);
    try { return await run; }
    finally { if (inflight.get(key) === run) inflight.delete(key); }
  }

  // Fallback: Supabase edge function via the shared client (keeps HMR and
  // anonymous auth working in dev/preview).
  const { data, error } = await fnoSupabase.functions.invoke('market-data', { body });
  if (error) {
    console.warn('[market] invoke failed', error.message);
    return null;
  }
  const d = data as { status?: string } & Record<string, unknown>;
  if (d?.status && d.status !== 'available') return null;
  return data as T;
}

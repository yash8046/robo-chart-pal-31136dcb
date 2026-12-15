// Thin client for calls that hit the fno-live edge function.
//
// Matches the market-data client pattern (src/lib/stocks/marketClient.ts):
// when VITE_MARKET_API_BASE is set (e.g. https://api.algoinsight.in), the
// request goes to the Cloudflare Worker's /live path and never touches the
// Supabase subdomain. When unset, falls back to the Supabase SDK invoke —
// same behaviour as before.
//
// Same applies to the fno-stream WebSocket: `fnoStreamUrl()` prefers
// wss://api.algoinsight.in/stream over the Supabase function URL when the
// proxy base is configured.

import { supabase } from '@/integrations/supabase/client';
import { FNO_ON_SEPARATE_PROJECT, fnoSupabase } from '@/integrations/supabase/fnoClient';

const PROXY_BASE = (import.meta.env.VITE_MARKET_API_BASE as string | undefined)?.replace(/\/$/, '');

export interface LiveInvokeError { status: number; retryAfterSeconds?: number; message?: string }

async function sessionAuthHeader(): Promise<Record<string, string>> {
  // Signed-in users forward their JWT so per-user features (rate-limit
  // bucket, replay authz) work. Signed-out requests go anonymous.
  if (FNO_ON_SEPARATE_PROJECT) return {};
  try {
    const { data: { session } } = await supabase.auth.getSession();
    return session ? { Authorization: `Bearer ${session.access_token}` } : {};
  } catch { return {}; }
}

/**
 * Invoke the fno-live edge function. Returns the parsed JSON on success,
 * `{ __error: LiveInvokeError }` on gateway error (including 429), or
 * `null` when the response body couldn't be parsed.
 */
export async function invokeFnoLive<T>(body: Record<string, unknown>): Promise<T | { __error: LiveInvokeError } | null> {
  if (PROXY_BASE) {
    const authHeaders = await sessionAuthHeader();
    try {
      const res = await fetch(`${PROXY_BASE}/live`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const retrySec = Number(res.headers.get('Retry-After'));
        return { __error: { status: res.status, retryAfterSeconds: Number.isFinite(retrySec) && retrySec > 0 ? retrySec : undefined } };
      }
      const data = await res.json().catch(() => null);
      return (data ?? null) as T | null;
    } catch (e) {
      console.warn('[fno-live] proxy failed', e);
      return { __error: { status: 0, message: e instanceof Error ? e.message : 'network' } };
    }
  }

  // Fallback: Supabase SDK (keeps HMR and anon auth working in dev).
  const { data, error } = await fnoSupabase.functions.invoke('fno-live', { body });
  if (error) {
    const context = (error as { context?: Response }).context;
    const status = context?.status ?? 0;
    const retryHeader = context?.headers?.get('Retry-After');
    const retrySec = Number(retryHeader);
    return { __error: { status, retryAfterSeconds: Number.isFinite(retrySec) && retrySec > 0 ? retrySec : undefined, message: error.message } };
  }
  return (data ?? null) as T | null;
}

export function isLiveInvokeError<T>(v: T | { __error: LiveInvokeError } | null): v is { __error: LiveInvokeError } {
  return !!v && typeof v === 'object' && '__error' in (v as object);
}

/** Resolve the fno-stream WebSocket URL. Prefers the Worker proxy when
 *  VITE_MARKET_API_BASE is set; otherwise builds the Supabase function URL.
 *
 *  When `accessToken` is passed the user's Supabase JWT rides as the
 *  `?access_token=` query param so the server can verify them. Browsers
 *  cannot set custom headers on `new WebSocket()`, so the URL is the
 *  only auth channel available — without this a signed-in pro user
 *  would be seen as a guest by fno-stream and clamped to the 5 s free
 *  cadence (the recurring "ticker not realtime" bug). */
export function fnoStreamUrl(accessToken?: string | null): string | null {
  let base: string;
  if (PROXY_BASE) {
    base = PROXY_BASE.replace(/^http/, 'ws') + '/stream';
  } else {
    const sbBase = import.meta.env.VITE_FNO_SUPABASE_URL || (FNO_ON_SEPARATE_PROJECT ? null : import.meta.env.VITE_SUPABASE_URL);
    if (!sbBase) return null;
    const u = new URL(String(sbBase));
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    u.pathname = '/functions/v1/fno-stream';
    base = u.toString();
  }
  if (accessToken && accessToken.length > 20) {
    const sep = base.includes('?') ? '&' : '?';
    return `${base}${sep}access_token=${encodeURIComponent(accessToken)}`;
  }
  return base;
}

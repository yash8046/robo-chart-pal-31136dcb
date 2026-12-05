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
import { fnoSupabase } from '@/integrations/supabase/fnoClient';

const PROXY_BASE = (import.meta.env.VITE_MARKET_API_BASE as string | undefined)?.replace(/\/$/, '');

// Maps the function action verb to the proxy path. Keep in sync with
// `cloudflare-worker/src/index.ts`.
const PROXY_PATHS: Record<string, string> = {
  quote:   '/market/quote',
  quotes:  '/market/quotes',
  depth:   '/market/depth',
  chart:   '/market/chart',
  company: '/market/company',
  search:  '/market/search',
};

export async function callMarket<T>(body: Record<string, unknown>): Promise<T | null> {
  const action = typeof body.action === 'string' ? body.action : '';

  // Direct proxy path (Cloudflare Worker). Supabase URL never enters the bundle.
  if (PROXY_BASE && action in PROXY_PATHS) {
    try {
      const res = await fetch(`${PROXY_BASE}${PROXY_PATHS[action]}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) { console.warn('[market] proxy', res.status); return null; }
      const data = await res.json();
      if (data?.status && data.status !== 'available') return null;
      return data as T;
    } catch (e) {
      console.warn('[market] proxy failed', e);
      return null;
    }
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

import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

type Action =
  | 'company-news'
  | 'earnings-calendar'
  | 'insider-transactions'
  | 'recommendation-trends'
  | 'stock-splits'
  | 'stock-dividends';

const memCache = new Map<string, { data: unknown; ts: number }>();
const MEM_TTL = 60 * 60 * 1000; // 1h client-side

export function useFinnhub<T = unknown>(action: Action, symbol: string | undefined | null) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState<boolean>(!!symbol);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!symbol) { setData(null); setLoading(false); return; }
    const key = `${action}:${symbol}`;
    const hit = memCache.get(key);
    if (hit && Date.now() - hit.ts < MEM_TTL) {
      setData(hit.data as T);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    (async () => {
      try {
        const { data: res, error: fnErr } = await supabase.functions.invoke('finnhub-proxy', {
          body: null,
          method: 'GET',
          // supabase-js v2 supports query via headers/URL; use direct URL fallback:
        } as never).catch(() => ({ data: null, error: new Error('invoke failed') } as never));

        // Fallback: build URL manually since invoke doesn't take query params.
        let payload: { data?: T; unsupported?: boolean; error?: string } | null =
          (res as { data?: T; unsupported?: boolean; error?: string } | null) ?? null;

        if (!payload || (fnErr as unknown)) {
          const url = `https://wfqgedgfwyfnqporblww.functions.supabase.co/finnhub-proxy?action=${encodeURIComponent(action)}&symbol=${encodeURIComponent(symbol)}`;
          const r = await fetch(url, {
            headers: { apikey: (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string) || '' },
          });
          payload = await r.json();
        }
        if (cancelled) return;
        if (payload?.error) throw new Error(payload.error);
        const d = (payload?.data ?? null) as T | null;
        memCache.set(key, { data: d, ts: Date.now() });
        setData(d);
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [action, symbol]);

  return { data, loading, error };
}

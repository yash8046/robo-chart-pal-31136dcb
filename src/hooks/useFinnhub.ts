import { useEffect, useState } from 'react';

type Action =
  | 'company-news'
  | 'earnings-calendar'
  | 'insider-transactions'
  | 'recommendation-trends'
  | 'stock-splits'
  | 'stock-dividends';

const memCache = new Map<string, { data: unknown; ts: number }>();
const MEM_TTL = 60 * 60 * 1000;

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string) || '';
const ANON_KEY = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string) || '';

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
        const url = `${SUPABASE_URL}/functions/v1/finnhub-proxy?action=${encodeURIComponent(action)}&symbol=${encodeURIComponent(symbol)}`;
        const res = await fetch(url, {
          headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` },
        });
        const json = await res.json();
        if (cancelled) return;
        if (json?.error) throw new Error(json.error);
        const d = (json?.data ?? null) as T | null;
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

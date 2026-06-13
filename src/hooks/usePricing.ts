import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { PricingPayload } from '@/lib/regionalPricing';
import { useAuth } from '@/contexts/AuthContext';

const CACHE_KEY = 'algo_pricing_v2';
const CACHE_TTL_MS = 10 * 60 * 1000;

interface CacheRecord {
  at: number;
  userId: string | null;
  payload: PricingPayload;
}

function readCache(userId: string | null): CacheRecord | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const rec = JSON.parse(raw) as CacheRecord;
    if ((rec.userId ?? null) !== userId) return null;
    if (Date.now() - rec.at > CACHE_TTL_MS) return null;
    return rec;
  } catch { return null; }
}

function writeCache(payload: PricingPayload, userId: string | null) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), userId, payload })); } catch { /* noop */ }
}

export function usePricing() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [payload, setPayload] = useState<PricingPayload | null>(() => readCache(userId)?.payload || null);
  const [loading, setLoading] = useState(!payload);
  const [error, setError] = useState<string | null>(null);
  const fetching = useRef(false);

  const refresh = useCallback(async (force = false) => {
    if (fetching.current) return;
    if (!force) {
      const cached = readCache(userId);
      if (cached) { setPayload(cached.payload); setLoading(false); return; }
    }
    fetching.current = true;
    setLoading(true);
    try {
      const { data, error: invErr } = await supabase.functions.invoke('get-pricing', { body: {} });
      if (invErr) throw invErr;
      if (data?.error) throw new Error(data.error);
      setPayload(data as PricingPayload);
      writeCache(data as PricingPayload, userId);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load pricing');
    } finally {
      fetching.current = false;
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    // Fire-and-forget: lock account country on first login (no-op for guests).
    supabase.functions.invoke('detect-country', { body: {} }).catch(() => { /* silent for guests */ });
    refresh(true);
  }, [refresh, userId]);

  const priceOf = useCallback(
    (plan: 'basic' | 'pro' | 'elite', period: 'monthly' | 'yearly') =>
      payload?.prices.find((p) => p.plan_code === plan && p.billing_period === period) || null,
    [payload],
  );

  const creditPackOf = useCallback(
    (planCode: 'credits_25' | 'credits_60' | 'credits_150') =>
      payload?.prices.find((p) => p.plan_code === planCode && p.billing_period === 'one_time') || null,
    [payload],
  );

  return { payload, loading, error, refresh, priceOf, creditPackOf };
}

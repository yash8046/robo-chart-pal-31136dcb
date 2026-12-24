import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

export interface AssignedVariant {
  experiment_key: string;
  variant_key: string;
  payload: Record<string, any>;
}

const memCache = new Map<string, AssignedVariant | null>();
const exposureFired = new Set<string>();

function cacheKey(uid: string, key: string) {
  return `exp:${uid}:${key}`;
}

async function assign(uid: string, key: string): Promise<AssignedVariant | null> {
  const ck = cacheKey(uid, key);
  if (memCache.has(ck)) return memCache.get(ck)!;
  try {
    const ss = sessionStorage.getItem(ck);
    if (ss) {
      const parsed = JSON.parse(ss) as AssignedVariant | null;
      memCache.set(ck, parsed);
      return parsed;
    }
  } catch {}
  const { data } = await (supabase as any).rpc('assign_experiment_variant', { _key: key });
  const value = (data ?? null) as AssignedVariant | null;
  memCache.set(ck, value);
  try { sessionStorage.setItem(ck, JSON.stringify(value)); } catch {}
  return value;
}

/** React hook that returns the sticky variant for the signed-in user, or null. */
export function useExperiment(key: string) {
  const { user } = useAuth();
  const [variant, setVariant] = useState<AssignedVariant | null>(null);
  const [loading, setLoading] = useState<boolean>(!!user);

  useEffect(() => {
    if (!user) { setVariant(null); setLoading(false); return; }
    let cancelled = false;
    setLoading(true);
    assign(user.id, key).then((v) => {
      if (cancelled) return;
      setVariant(v);
      setLoading(false);
      if (v && !exposureFired.has(`${user.id}:${key}`)) {
        exposureFired.add(`${user.id}:${key}`);
        void (supabase as any).rpc('record_experiment_event', {
          _experiment_key: key,
          _event_type: 'exposure',
        }).then(undefined, () => {}); // a query has no catch()
      }
    });
    return () => { cancelled = true; };
  }, [user, key]);

  return { variant, loading };
}

/** Fire a conversion event for the current user/experiment. Safe to call without checking assignment. */
export async function trackExperimentConversion(
  experimentKey: string,
  metricKey?: string,
  value: number = 1,
  metadata: Record<string, any> = {},
) {
  try {
    await (supabase as any).rpc('record_experiment_event', {
      _experiment_key: experimentKey,
      _event_type: 'conversion',
      _metric_key: metricKey ?? null,
      _value: value,
      _metadata: metadata,
    });
  } catch {}
}

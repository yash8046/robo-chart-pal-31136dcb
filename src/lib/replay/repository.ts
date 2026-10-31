import { supabase } from '@/integrations/supabase/client';
import { validateDataset } from '../../../supabase/functions/_shared/replay/engine';
import type { ReplayCapabilities, ReplayDataset, ReplaySession } from '../../../supabase/functions/_shared/replay/types';

export type { ReplayCapabilities, ReplayDataset, ReplaySession };
export interface ReplayCatalog { capabilities: ReplayCapabilities; datasets: { id: string; trading_date: string; source: string; synthetic: boolean }[]; sessions: Pick<ReplaySession, 'id' | 'dataset_id' | 'contract_id' | 'cursor' | 'updated_at'>[] }

export async function replayRequest<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('fno-replay', { body });
  if (error) {
    const context = (error as { context?: Response }).context;
    if (context) {
      const payload = await context.json().catch(() => null);
      if (payload?.error) throw new Error(payload.error);
    }
    throw new Error(error.message);
  }
  if (data?.error) throw new Error(data.error);
  return data as T;
}

/** Bounded user-scoped in-memory cache; no duplicate dataset downloads per clock tick. */
const cache = new Map<string, ReplayDataset>();
const pending = new Map<string, Promise<ReplayDataset>>();
export async function loadReplayDataset(userId: string, datasetId: string): Promise<ReplayDataset> {
  const key = `${userId}:${datasetId}`;
  const existing = cache.get(key);
  if (existing) return existing;
  const inflight = pending.get(key);
  if (inflight) return inflight;
  const request = replayRequest<{ dataset: ReplayDataset }>({ action: 'dataset', datasetId }).then(({ dataset }) => {
    validateDataset(dataset);
    if (cache.size >= 3) { const first = cache.keys().next().value; if (first) cache.delete(first); }
    cache.set(key, dataset);
    return dataset;
  }).finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}
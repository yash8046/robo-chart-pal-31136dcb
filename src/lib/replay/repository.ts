import { fnoSupabase } from '@/integrations/supabase/fnoClient';
import { readSupabaseErrorPayload, supabaseErrorStatus } from '@/lib/supabaseErrorPayload';
import { validateDataset } from '../../../supabase/functions/_shared/replay/engine';
import { assertReplaySpecs, buildReplayDataset, type ReplayUnderlyingPayload } from '../../../supabase/functions/_shared/replay/historical';
import type { FnoInstrument } from '../../../supabase/functions/_shared/options/instruments';
import type { ReplayCapabilities, ReplayDataset, ReplaySession } from '../../../supabase/functions/_shared/replay/types';

export type { ReplayCapabilities, ReplayDataset, ReplaySession };
export interface ReplayDay { id: string; trading_date: string; interval: number | null; stored: boolean; synthetic: boolean; source: string }
export interface ReplaySavedSession extends Pick<ReplaySession, 'id' | 'dataset_id' | 'contract_id' | 'cursor' | 'updated_at'> {
  date: string | null; underlying: string | null; synthetic: boolean; total: number; progress: number | null; retired: boolean;
}
export interface ReplayCatalog { capabilities: ReplayCapabilities; initialCash: number; symbol: string; days: ReplayDay[]; samples: ReplayDay[]; sessions: ReplaySavedSession[] }
/** Server answer carrying everything needed to rebuild the identical dataset locally. */
export type ReplayDatasetSource = { payload: ReplayUnderlyingPayload; instrument: FnoInstrument } | { dataset: ReplayDataset };

/** Market-data source could not supply the day (typed, not a crash). */
export class ReplayUnavailableError extends Error {}
export class ReplayRequestError extends Error { constructor(message: string, public status: number, public code?: string) { super(message); } }

export async function replayRequest<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await fnoSupabase.functions.invoke('fno-replay', { body });
  if (error) {
    const payload = await readSupabaseErrorPayload(error);
    if (payload?.error) throw new ReplayRequestError(payload.error, supabaseErrorStatus(error), payload.code);
    throw new Error(error.message);
  }
  if (data?.status === 'unavailable') throw new ReplayUnavailableError(data.message ?? 'Historical data is unavailable for this day.');
  if (data?.error) throw new Error(data.error);
  return data as T;
}

/** Rebuilds with the exact live spec the server used and re-checks it. */
export function datasetFromSource(source: ReplayDatasetSource): ReplayDataset {
  if ('dataset' in source) return validateDataset(source.dataset);
  const dataset = buildReplayDataset(source.payload, source.instrument);
  assertReplaySpecs(dataset, source.instrument);
  return dataset;
}

/** Bounded user-scoped in-memory cache; no duplicate dataset downloads per clock tick. */
const cache = new Map<string, ReplayDataset>();
const pending = new Map<string, Promise<ReplayDataset>>();
const remember = (key: string, dataset: ReplayDataset) => {
  if (cache.size >= 3) { const first = cache.keys().next().value; if (first) cache.delete(first); }
  cache.set(key, dataset);
};
export function cacheReplayDataset(userId: string, source: ReplayDatasetSource): ReplayDataset {
  const dataset = datasetFromSource(source);
  remember(`${userId}:${dataset.id}`, dataset);
  return dataset;
}
export async function loadReplayDataset(userId: string, datasetId: string): Promise<ReplayDataset> {
  const key = `${userId}:${datasetId}`;
  const existing = cache.get(key);
  if (existing) return existing;
  const inflight = pending.get(key);
  if (inflight) return inflight;
  const request = replayRequest<ReplayDatasetSource>({ action: 'dataset', datasetId }).then(source => {
    const dataset = datasetFromSource(source);
    remember(key, dataset);
    return dataset;
  }).finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

/** One row per saved session (by id), newest first. */
export function dedupeSessions<T extends { id: string; updated_at?: string }>(sessions: T[]): T[] {
  return [...new Map(sessions.map(s => [s.id, s])).values()].sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''));
}

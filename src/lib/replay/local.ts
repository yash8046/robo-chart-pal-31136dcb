import { z } from 'zod';
import { applyReplayAction, rebuildReplayLedger, REPLAY_SPEEDS, REPLAY_TIMEFRAMES } from '../../../supabase/functions/_shared/replay/engine';
import type { ReplayAction, ReplayDataset } from '../../../supabase/functions/_shared/replay/types';

const actionSchema = z.object({ id: z.string().uuid(), index: z.number().int().nonnegative(), type: z.enum(['open', 'close', 'limit', 'cancel', 'protect']), contractId: z.string().min(1), price: z.number().positive().optional(), stop: z.number().positive().optional(), target: z.number().positive().optional(), side: z.enum(['buy', 'sell']).optional(), lots: z.number().int().min(1).max(100).optional(), positionId: z.string().uuid().optional(), match: z.boolean().optional() });
const recordSchema = z.object({ v: z.literal(1), actions: z.array(actionSchema).max(500), cursor: z.number().int(), speed: z.number().refine(n => REPLAY_SPEEDS.includes(n)), timeframe: z.number().int(), contractId: z.string(), initialCash: z.number().finite().positive(), sessionId: z.string().uuid(), note: z.string().max(2000).optional() });
export interface LocalReplayRecord { v: 1; actions: ReplayAction[]; cursor: number; speed: number; timeframe: number; contractId: string; initialCash: number; sessionId: string; /** The user's own words about this day. */ note?: string }
export const replayStorageKey = (uid: string, datasetId: string) => `algoinsight:replay:v1:${uid}:${datasetId}`;
export const clampReplayCursor = (cursor: number, count: number) => Number.isFinite(cursor) ? Math.max(0, Math.min(Math.trunc(cursor), Math.max(0, count - 1))) : 0;

export function readLocalReplay(uid: string, dataset: ReplayDataset): LocalReplayRecord | null {
  const key = replayStorageKey(uid, dataset.id);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const saved = recordSchema.parse(JSON.parse(raw)) as LocalReplayRecord;
    const actions = saved.actions.filter(a => a.index < dataset.underlyingReference.length);
    // Validate the entire action history, not just the currently visible prefix.
    rebuildReplayLedger(saved.initialCash, actions, dataset, dataset.underlyingReference.length - 1);
    const contractId = dataset.contracts.some(c => c.id === saved.contractId) ? saved.contractId : dataset.contracts[0]?.id ?? '';
    const timeframe = REPLAY_TIMEFRAMES.includes(saved.timeframe) && saved.timeframe >= dataset.intervalSeconds && saved.timeframe % dataset.intervalSeconds === 0 ? saved.timeframe : dataset.intervalSeconds;
    return { ...saved, actions, contractId, timeframe, cursor: clampReplayCursor(saved.cursor, dataset.underlyingReference.length) };
  } catch { try { localStorage.removeItem(key); } catch { /* storage unavailable */ } return null; }
}
export function writeLocalReplay(uid: string, datasetId: string, record: LocalReplayRecord) {
  try {
    localStorage.setItem(replayStorageKey(uid, datasetId), JSON.stringify(record));
    const key = `algoinsight:replay:index:${uid}`;
    const ids = JSON.parse(localStorage.getItem(key) ?? '[]') as string[];
    localStorage.setItem(key, JSON.stringify([datasetId, ...ids.filter(id => id !== datasetId)].slice(0, 100)));
  } catch { /* quota/private WebView: memory still works */ }
}
export function localReplayDays(uid: string): string[] {
  try { const ids: unknown = JSON.parse(localStorage.getItem(`algoinsight:replay:index:${uid}`) ?? '[]'); return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string' && !!localStorage.getItem(replayStorageKey(uid, id))) : []; } catch { return []; }
}
export function localReplaySummary(uid: string, datasetId: string): LocalReplayRecord | null {
  try { return recordSchema.parse(JSON.parse(localStorage.getItem(replayStorageKey(uid, datasetId)) ?? 'null')) as LocalReplayRecord; } catch { return null; }
}
export function removeLocalReplay(uid: string, datasetId: string) {
  try { localStorage.removeItem(replayStorageKey(uid, datasetId)); } catch { /* unavailable */ }
}
/** Same shared engine; a new order branches at the cursor and never executes abandoned future fills. */
export function appendLocalReplayAction(initialCash: number, actions: ReplayAction[], dataset: ReplayDataset, cursor: number, action: ReplayAction) {
  if (action.index !== cursor) throw new Error('Order does not match the completed replay bar.');
  return applyReplayAction(rebuildReplayLedger(initialCash, actions, dataset, cursor), action, dataset).actions;
}

/** Single-flight trailing-edge snapshots. Network latency never gates local operations. */
export class ReplayBackgroundSync<T> {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private dirty = false;
  private disposed = false;
  constructor(private read: () => T | null, private send: (snapshot: T) => Promise<void>, private failed: (error: unknown) => void, private delay = 700) {}
  schedule() {
    if (this.disposed) return;
    this.dirty = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; void this.flush(); }, this.delay);
  }
  async flush() {
    if (this.disposed || this.running || !this.dirty) return;
    const snapshot = this.read();
    if (!snapshot) return;
    this.dirty = false; this.running = true;
    let succeeded = false;
    try { await this.send(snapshot); succeeded = true; }
    catch (error) { this.dirty = true; this.failed(error); }
    finally { this.running = false; }
    if (succeeded && this.dirty) this.schedule();
    // Retry only on another transition/online event, never a background retry storm.
  }
  dispose() { this.disposed = true; if (this.timer) clearTimeout(this.timer); }
}
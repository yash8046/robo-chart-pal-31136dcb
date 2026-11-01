import { describe, expect, it, vi } from 'vitest';
import { replayActionPrefix, ReplaySyncConflict, saveReplayCheckpoint } from '@/lib/replay/sync';
import { sampleReplayDataset } from '../../supabase/functions/_shared/replay/fixtures';
import { createReplayLedger } from '../../supabase/functions/_shared/replay/engine';
import type { ReplayAction, ReplaySession } from '../../supabase/functions/_shared/replay/types';

const dataset = sampleReplayDataset('2026-10-29');
const action: ReplayAction = { id: 'trade', type: 'open', index: 16, contractId: dataset.contracts[0].id, side: 'buy', lots: 1 };
const session = (version: number, actions: ReplayAction[] = []): ReplaySession => ({ id: 'session', dataset_id: dataset.id, contract_id: action.contractId, cursor: 16, speed: 1, timeframe: 60, initial_cash: 100000000, version, state: { ...createReplayLedger(100000000), actions } });

describe('replay checkpoint conflict recovery', () => {
  it('retries once with the server version and retains local pending actions', async () => {
    const send = vi.fn().mockResolvedValueOnce({ status: 'conflict', session: session(7) }).mockResolvedValueOnce({ session: session(8, [action]) });
    const saved = await saveReplayCheckpoint(session(0), [action], send, () => true);
    expect(send.mock.calls).toEqual([[0], [7]]);
    expect(saved?.version).toBe(8); expect(saved?.state.actions).toEqual([action]);
  });
  it('does not overwrite a divergent remote trade', async () => {
    const send = vi.fn().mockResolvedValue({ status: 'conflict', session: session(7, [{ ...action, id: 'remote' }]) });
    await expect(saveReplayCheckpoint(session(6), [action], send, () => true)).rejects.toBeInstanceOf(ReplaySyncConflict);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('compares fill details rather than treating matching IDs as permission to overwrite', () => {
    expect(replayActionPrefix([action], [{ ...action, lots: 2 }])).toBe(false);
    expect(replayActionPrefix([action], [{ ...action, index: 17 }])).toBe(false);
    expect(replayActionPrefix([action], [action])).toBe(true);
  });
  it('permits a local rewind branch if the remote history has not changed from the base', async () => {
    const branch = { ...action, id: 'branch', index: 10 };
    const send = vi.fn().mockResolvedValueOnce({ status: 'conflict', session: session(7, [action]) }).mockResolvedValueOnce({ session: session(8, [branch]) });
    expect((await saveReplayCheckpoint(session(6, [action]), [branch], send, () => true))?.state.actions).toEqual([branch]);
    expect(send).toHaveBeenCalledTimes(2);
  });
  it('stops after a second contention instead of creating a retry storm', async () => {
    const send = vi.fn().mockResolvedValue({ status: 'conflict', session: session(7) });
    await expect(saveReplayCheckpoint(session(6), [action], send, () => true)).rejects.toBeInstanceOf(ReplaySyncConflict);
    expect(send).toHaveBeenCalledTimes(2);
  });
  it('ignores an old save acknowledgement after switching sessions', async () => {
    const send = vi.fn().mockResolvedValue({ status: 'conflict', session: session(7) });
    expect(await saveReplayCheckpoint(session(6), [action], send, () => false)).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
  });
});
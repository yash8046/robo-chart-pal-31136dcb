import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendLocalReplayAction, clampReplayCursor, readLocalReplay, replayStorageKey, ReplayBackgroundSync, writeLocalReplay, type LocalReplayRecord } from '@/lib/replay/local';
import { validReplayChartBars } from '@/lib/replay/chartData';
import { sampleReplayDataset } from '../../supabase/functions/_shared/replay/fixtures';
import { rebuildReplayLedger, ReplayClock, visibleReplayBars } from '../../supabase/functions/_shared/replay/engine';
import { replayDateState, replayIntervalFor } from '../../supabase/functions/_shared/replay/calendar';
import { setIndianHolidays } from '../../supabase/functions/_shared/tradingCalendar';

const dataset = sampleReplayDataset('2026-10-29');
const initial = (): LocalReplayRecord => ({ v: 1, actions: [], cursor: 16, speed: 1, timeframe: 60, contractId: dataset.contracts[0].id, initialCash: 100_000_000, sessionId: '00000000-0000-4000-8000-000000000001' });
beforeEach(() => localStorage.clear());
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); setIndianHolidays(null); });

describe('local-first replay', () => {
  it('cached hydration never checkpoints version 0 before resume supplies the cloud version', async () => {
    vi.useFakeTimers(); const record = initial(); let ready = false; let version = 0;
    const send = vi.fn().mockResolvedValue(undefined);
    const sync = new ReplayBackgroundSync(() => ready ? { record, version } : null, send, vi.fn());
    sync.schedule(); await vi.advanceTimersByTimeAsync(1400);
    expect(send).not.toHaveBeenCalled();
    version = 9; ready = true; record.cursor = 20; sync.schedule();
    await vi.advanceTimersByTimeAsync(700);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ record, version: 9 });
    sync.dispose();
  });
  it('10 rapid orders execute locally, leave cursor/playback intact, and send one trailing snapshot after 700ms', async () => {
    vi.useFakeTimers();
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    const record = initial();
    const send = vi.fn().mockResolvedValue(undefined);
    const sync = new ReplayBackgroundSync(() => record, send, vi.fn());
    const clock = new ReplayClock(dataset.underlyingReference.map(b => b.time), record.cursor, i => { record.cursor = i; });
    clock.play(1);
    for (let i = 0; i < 10; i++) {
      record.actions = appendLocalReplayAction(record.initialCash, record.actions, dataset, record.cursor, { id: crypto.randomUUID(), type: 'open', index: record.cursor, contractId: record.contractId, side: 'buy', lots: 1 });
      writeLocalReplay('owner', dataset.id, record); sync.schedule();
    }
    expect(rebuildReplayLedger(record.initialCash, record.actions, dataset, record.cursor).positions).toHaveLength(10);
    expect(record.cursor).toBe(16); expect(clock.playing).toBe(true);
    expect(send).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(699); expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1); expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(300); expect(record.cursor).toBe(17);
    clock.dispose(); sync.dispose();
  });
  it('smooth seeks coalesce settings and read current refs, not stale closures', async () => {
    vi.useFakeTimers(); const record = initial(); const send = vi.fn().mockResolvedValue(undefined);
    const sync = new ReplayBackgroundSync(() => ({ ...record }), send, vi.fn());
    for (let i = 0; i < 100; i++) { record.cursor = clampReplayCursor(i, 375); sync.schedule(); }
    record.speed = 12; record.timeframe = 300;
    expect(send).not.toHaveBeenCalled(); await vi.advanceTimersByTimeAsync(700);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ cursor: 99, speed: 12, timeframe: 300 })); sync.dispose();
  });
  it('offline orders survive restore with no request and pending sync does not retry in a loop', async () => {
    vi.useFakeTimers(); const record = initial();
    record.actions = appendLocalReplayAction(record.initialCash, [], dataset, 16, { id: crypto.randomUUID(), type: 'open', index: 16, contractId: record.contractId, side: 'sell', lots: 1 });
    writeLocalReplay('owner', dataset.id, record);
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    const restored = readLocalReplay('owner', dataset);
    expect(restored?.actions).toEqual(record.actions); expect(fetch).not.toHaveBeenCalled();
    const failed = vi.fn(); const send = vi.fn().mockRejectedValue(new Error('offline'));
    const sync = new ReplayBackgroundSync(() => record, send, failed); sync.schedule();
    await vi.advanceTimersByTimeAsync(700); expect(failed).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10000); expect(send).toHaveBeenCalledTimes(1); sync.dispose();
  });
  it('serializes snapshots while preserving transitions during a slow acknowledgement', async () => {
    vi.useFakeTimers(); let release: (() => void) | undefined;
    const record = initial(); const send = vi.fn().mockImplementationOnce(() => new Promise<void>(r => { release = r; })).mockResolvedValue(undefined);
    const sync = new ReplayBackgroundSync(() => ({ ...record }), send, vi.fn());
    sync.schedule(); await vi.advanceTimersByTimeAsync(700);
    record.cursor = 50; sync.schedule(); await vi.advanceTimersByTimeAsync(700); expect(send).toHaveBeenCalledTimes(1);
    release?.(); await vi.advanceTimersByTimeAsync(700);
    expect(send).toHaveBeenCalledTimes(2); expect(send.mock.calls[1][0].cursor).toBe(50); sync.dispose();
  });
  it('duplicate action ID has one effect; rewind plus a new trade abandons future trades', () => {
    const record = initial(); const action = { id: crypto.randomUUID(), type: 'open' as const, index: 16, contractId: record.contractId, side: 'buy' as const, lots: 1 };
    const first = appendLocalReplayAction(record.initialCash, [], dataset, 16, action);
    expect(appendLocalReplayAction(record.initialCash, first, dataset, 16, action)).toHaveLength(1);
    const next = appendLocalReplayAction(record.initialCash, first, dataset, 10, { ...action, id: crypto.randomUUID(), index: 10 });
    expect(next).toHaveLength(1); expect(next[0].index).toBe(10);
    expect(() => appendLocalReplayAction(record.initialCash, [], dataset, 10, action)).toThrow('completed replay bar');
  });
});

describe('saved sessions and chart boundaries', () => {
  it('clamps an old saved cursor, removes out-of-range actions and repairs timeframe/contract locally', () => {
    const saved = initial(); saved.cursor = 500; saved.timeframe = 7; saved.contractId = 'retired';
    saved.actions = [{ id: crypto.randomUUID(), index: 500, type: 'open', contractId: 'retired', side: 'buy', lots: 1 }];
    writeLocalReplay('owner', dataset.id, saved);
    const result = readLocalReplay('owner', dataset);
    expect(result?.cursor).toBe(374); expect(result?.actions).toEqual([]); expect(result?.timeframe).toBe(60); expect(result?.contractId).toBe(dataset.contracts[0].id);
  });
  it('invalid records delete only that owner/day; storage exceptions do not break trading', () => {
    writeLocalReplay('other', dataset.id, initial());
    localStorage.setItem(replayStorageKey('owner', dataset.id), '{broken');
    expect(readLocalReplay('owner', dataset)).toBeNull(); expect(readLocalReplay('other', dataset)).not.toBeNull();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(() => writeLocalReplay('owner', dataset.id, initial())).not.toThrow();
  });
  it('rejects nonfinite/malformed OHLCV and repeated/descending timestamps without manufacturing bars', () => {
    const bar = { time: 10, open: 100, close: 101, high: 102, low: 99 };
    expect(validReplayChartBars([bar, { ...bar }, { ...bar, time: 9 }, { ...bar, time: 20, high: 98 }, { ...bar, time: 30, volume: NaN }, { ...bar, time: 40 }])).toEqual([bar, { ...bar, time: 40 }]);
  });
  it('aggregated chart bars never invent volume on a volume-less index', () => {
    const contract = { ...dataset.contracts[0], bars: dataset.contracts[0].bars.map(({ volume, ...bar }) => bar) };
    const bars = visibleReplayBars(contract, contract.bars[20].time, 300, 60);
    expect(bars.every(bar => bar.volume === undefined)).toBe(true);
    expect(bars.at(-1)?.close).toBe(contract.bars[20].close);
  });
});

describe('historical dates', () => {
  it('recognizes weekend/holiday separately and accepts a verified special Saturday session', () => {
    expect(replayDateState('2026-10-31', false)).toBe('weekend');
    expect(replayDateState('2026-10-31', true)).toBe('session');
    setIndianHolidays({ '2026-10-29': 'Test holiday' });
    expect(replayDateState('2026-10-29', false)).toBe('holiday');
    expect(replayDateState('2026-10-30', false)).toBe('no_local_data');
    expect(replayDateState('2026-10-30', true, true)).toBe('load_failed');
  });
  it('uses IST session close: 29 October is eligible but December 2024 is outside provider retention', () => {
    const now = Date.parse('2026-11-01T19:50:00Z');
    expect(replayIntervalFor('2026-10-29', now)).toBe(60);
    expect(replayIntervalFor('2024-12-29', now)).toBeNull();
    expect(replayIntervalFor('2026-10-29', Date.parse('2026-10-29T09:59:59Z'))).toBeNull();
    expect(replayIntervalFor('2026-10-29', Date.parse('2026-10-29T10:00:00Z'))).toBe(60);
  });
});
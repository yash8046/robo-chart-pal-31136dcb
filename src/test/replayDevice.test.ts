import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendLocalReplayAction, localReplayDays, readLocalReplay, writeLocalReplay, type LocalReplayRecord } from '@/lib/replay/local';
import { registerOfflineReplay, replayAvailableOffline } from '@/lib/replay/offline';
import { sampleReplayDataset } from '../../supabase/functions/_shared/replay/fixtures';
import { rebuildReplayLedger, ReplayClock } from '../../supabase/functions/_shared/replay/engine';
import { completedReplayDate, replayIntervalFor } from '../../supabase/functions/_shared/replay/calendar';
import { accessibleReplayDates } from '../../supabase/functions/_shared/replay/access';
import { setIndianHolidays } from '../../supabase/functions/_shared/tradingCalendar';

const data = sampleReplayDataset('2026-10-29');
const record = (): LocalReplayRecord => ({ v: 1, initialCash: 100000000, actions: [], cursor: 16, speed: 1, timeframe: 60, contractId: data.contracts[0].id, sessionId: crypto.randomUUID() });
beforeEach(() => localStorage.clear());
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); setIndianHolidays(null); });

describe('device-only replay', () => {
  it('executes ten orders and one close while playback runs, persists all eleven actions and never fetches', async () => {
    vi.useFakeTimers(); const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    const saved = record(); const clock = new ReplayClock(data.underlyingReference.map(b => b.time), 16, i => { saved.cursor = i; }); clock.play(1);
    for (let i = 0; i < 10; i++) {
      saved.actions = appendLocalReplayAction(saved.initialCash, saved.actions, data, saved.cursor, { id: crypto.randomUUID(), index: saved.cursor, contractId: saved.contractId, type: 'open', side: 'buy', lots: 1 });
      writeLocalReplay('owner', data.id, saved);
    }
    await vi.advanceTimersByTimeAsync(1000);
    const position = rebuildReplayLedger(saved.initialCash, saved.actions, data, saved.cursor).positions[0];
    saved.actions = appendLocalReplayAction(saved.initialCash, saved.actions, data, saved.cursor, { id: crypto.randomUUID(), index: saved.cursor, contractId: saved.contractId, type: 'close', positionId: position.id });
    writeLocalReplay('owner', data.id, saved);
    expect(saved.actions).toHaveLength(11); expect(clock.playing).toBe(true); expect(saved.cursor).toBe(17);
    expect(readLocalReplay('owner', data)?.actions).toEqual(saved.actions);
    expect(rebuildReplayLedger(saved.initialCash, saved.actions, data, saved.cursor).positions).toHaveLength(9);
    expect(fetch).not.toHaveBeenCalled(); clock.dispose();
  });
  it('isolates progress and local session lists by owner and day', () => {
    const saved = record(); writeLocalReplay('a', data.id, saved);
    const next = sampleReplayDataset('2026-10-30'); writeLocalReplay('a', next.id, { ...saved, cursor: 30 });
    expect(localReplayDays('a')).toEqual([next.id, data.id]); expect(localReplayDays('b')).toEqual([]);
    expect(readLocalReplay('b', data)).toBeNull(); expect(readLocalReplay('a', data)?.cursor).toBe(16); expect(readLocalReplay('a', next)?.cursor).toBe(30);
  });
  it('bypasses the offline shield only while an initialized replay is mounted', () => {
    expect(replayAvailableOffline()).toBe(false); const dispose = registerOfflineReplay();
    expect(replayAvailableOffline()).toBe(true); dispose(); expect(replayAvailableOffline()).toBe(false);
  });
  it('eligible December 2024 weekdays remain selectable but outside provider retention', () => {
    const now = Date.parse('2026-11-01T20:00:00Z');
    expect(completedReplayDate('2024-12-02', now)).toBe(true); expect(replayIntervalFor('2024-12-02', now)).toBeNull();
  });
  it('excludes holidays, weekends and incomplete dates but admits verified special sessions', () => {
    const now = Date.parse('2026-11-01T20:00:00Z'); setIndianHolidays({ '2026-10-29': 'holiday' });
    expect(completedReplayDate('2026-10-29', now)).toBe(false); expect(completedReplayDate('2026-10-29', now, true)).toBe(true);
    expect(completedReplayDate('2026-10-31', now)).toBe(false); expect(completedReplayDate('2026-10-31', now, true)).toBe(true);
    expect(completedReplayDate('2026-11-02', now)).toBe(false);
  });
  it('older archives do not expand the Free two-date entitlement', () => {
    const entries = ['2026-10-30','2026-10-29','2024-12-02'].map(trading_date => ({ id: trading_date, trading_date, min_plan: 'free' }));
    expect(accessibleReplayDates(entries, false, 2).map(e => e.id)).toEqual(['2026-10-30','2026-10-29']);
    expect(accessibleReplayDates(entries, true, 2)).toHaveLength(3);
  });
});
import { describe, it, expect, vi } from 'vitest';
import { ReplayClock } from '../../supabase/functions/_shared/replay/engine';

const tl = (n: number) => Array.from({ length: n }, (_, i) => i * 60);

// Priority-1 defect: "Replay bar is out of range" was ReplayClock.seek() throwing when a stale
// cursor exceeded a changed timeline. Navigation must clamp to [0, N-1], never throw.
describe('ReplayClock cursor bounds', () => {
  it('repeated next, rewind, nonfinite cursor and timeframe changes retain valid completed indices', () => {
    const clock = new ReplayClock(tl(3), 0, vi.fn());
    for (let i = 0; i < 20; i++) clock.seek(clock.index + 1);
    expect(clock.index).toBe(2);
    clock.seek(0); expect(clock.index).toBe(0);
    clock.seek(NaN); expect(clock.index).toBe(0);
    clock.seek(Infinity); expect(clock.index).toBe(0);
    // A display timeframe does not change the engine timeline or its cursor.
    clock.seek(1); expect(clock.index).toBe(1); clock.dispose();
  });
  it('seeks within bounds and reports the index', () => {
    const cb = vi.fn();
    const c = new ReplayClock(tl(10), 0, cb);
    c.seek(5);
    expect(c.index).toBe(5);
    expect(cb).toHaveBeenLastCalledWith(5);
  });

  it('clamps a negative index to 0', () => {
    const cb = vi.fn();
    const c = new ReplayClock(tl(10), 0, cb);
    expect(() => c.seek(-4)).not.toThrow();
    expect(c.index).toBe(0);
    expect(cb).toHaveBeenLastCalledWith(0);
  });

  it('clamps an index >= N to N-1 (never throws) — the end-of-session case', () => {
    const cb = vi.fn();
    const c = new ReplayClock(tl(10), 0, cb);
    expect(() => c.seek(10)).not.toThrow();
    expect(c.index).toBe(9);
    expect(cb).toHaveBeenLastCalledWith(9);
  });

  it('clamps a stale start cursor from a longer (previous) timeline at construction', () => {
    const c = new ReplayClock(tl(3), 50, () => {});
    expect(c.index).toBe(2);
  });

  it('no-ops on an empty timeline instead of throwing', () => {
    const cb = vi.fn();
    const c = new ReplayClock([], 0, cb);
    expect(() => c.seek(4)).not.toThrow();
    expect(c.index).toBe(0);
  });

  it('a one-candle dataset stays at index 0', () => {
    const cb = vi.fn();
    const c = new ReplayClock(tl(1), 0, cb);
    c.seek(5);
    expect(c.index).toBe(0);
  });

  it('playback advances and stops at the last candle', () => {
    vi.useFakeTimers();
    const cb = vi.fn();
    const c = new ReplayClock(tl(3), 0, cb);
    c.play(1000);
    vi.advanceTimersByTime(20);
    expect(c.index).toBe(2);
    expect(c.playing).toBe(false);
    c.dispose();
    vi.useRealTimers();
  });
});

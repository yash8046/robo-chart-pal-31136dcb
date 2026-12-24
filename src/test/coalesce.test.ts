import { afterEach, expect, it, vi } from 'vitest';
import { coalesce } from '@/lib/coalesce';

afterEach(() => vi.useRealTimers());

function harness(staleMs?: number) {
  const finish: (() => void)[] = [];
  const run = vi.fn(() => new Promise<void>(resolve => { finish.push(resolve); }));
  return { run, finish, load: coalesce(run, staleMs) };
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

it('turns a burst of loads into one run and one fresh follow-up', async () => {
  const { run, finish, load } = harness();
  const first = load();
  const rest = [load(), load(), load(), load()];
  expect(run).toHaveBeenCalledTimes(1);
  finish[0](); await first; await settle();
  expect(run).toHaveBeenCalledTimes(2); // started after everyone in the burst had asked
  finish[1](); await Promise.all(rest);
  expect(run).toHaveBeenCalledTimes(2);
  void load();
  expect(run).toHaveBeenCalledTimes(3);
});

it('still runs the follow-up when the first run fails', async () => {
  const run = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
  const load = coalesce(run);
  const first = load(); const second = load();
  await expect(first).rejects.toThrow('offline');
  await second;
  expect(run).toHaveBeenCalledTimes(2);
});

it('does not wait for a run stuck on a dead connection', () => {
  vi.useFakeTimers();
  const { run, load } = harness(10_000);
  void load();
  vi.advanceTimersByTime(10_001);
  void load();
  expect(run).toHaveBeenCalledTimes(2);
});

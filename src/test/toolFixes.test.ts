import { expect, it } from 'vitest';
import { daySnapshot } from '@/lib/tools/dayChange';
import { toolErrorMessage } from '@/lib/tools/errors';

const day = (iso: string, close: number) => ({ time: Date.parse(iso) / 1000, close });

it('measures an index move from the previous session, not the first candle in the range', () => {
  const candles = [day('2026-11-02T04:00:00Z', 50), day('2026-12-21T04:00:00Z', 100), day('2026-12-22T04:00:00Z', 101)];
  expect(daySnapshot({ candles }).changePct).toBeCloseTo(1);
  expect(daySnapshot({ candles: [...candles, day('2026-12-22T09:00:00Z', 102)] }).changePct).toBeCloseTo(2);
  expect(daySnapshot({ candles: candles.slice(0, 1) })).toEqual({ price: 50, changePct: null });
  expect(daySnapshot({ candles: [] })).toEqual({ price: null, changePct: null });
});

it('uses the live quote when the daily candles lag a session behind', () => {
  const snapshot = daySnapshot({
    candles: [day('2026-12-18T03:45:00Z', 90), day('2026-12-21T03:45:00Z', 100)],
    regularMarketPrice: 98, regularMarketTime: Date.parse('2026-12-22T10:00:00Z') / 1000,
  });
  expect(snapshot.price).toBe(98);
  expect(snapshot.changePct).toBeCloseTo(-2);
});

it('tells guests to sign in instead of blaming the data source', () => {
  expect(toolErrorMessage({ context: { status: 401 } }, 'Down')).toBe('Sign in to use this tool.');
  expect(toolErrorMessage({ context: { status: 500 } }, 'Down')).toBe('Down');
});

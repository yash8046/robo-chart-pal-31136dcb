import { describe, expect, it } from 'vitest';
import { aggregateCandles, cryptoSourceInterval, detailChangeReference, intradaySeconds, nextLiveBar } from '@/lib/detailTimeframes';

const candles = Array.from({ length: 12 }, (_, n) => ({ time: 180 + n * 60, open: 100 + n, high: 102 + n, low: 99 + n, close: 101 + n, volume: 10 }));

describe('detail candle durations', () => {
  for (const [tf, seconds] of [['1m', 60], ['3m', 180], ['5m', 300], ['15m', 900], ['30m', 1800], ['45m', 2700], ['1H', 3600], ['2H', 7200], ['3H', 10800], ['4H', 14400], ['8H', 28800], ['12H', 43200]] as const) {
    it(`resolves ${tf} exactly`, () => expect(intradaySeconds(tf)).toBe(seconds));
  }
  it('forms real 3-minute OHLCV candles from 1-minute bars', () => {
    expect(aggregateCandles(candles, 180)[0]).toEqual({ time: 180, open: 100, high: 104, low: 99, close: 103, volume: 30 });
    expect(aggregateCandles(candles, 180)).toHaveLength(4);
  });
  it('keeps a new stock session separate even inside a multi-hour bucket', () => {
    const sessions = [...candles.slice(0, 3), { ...candles[0], time: 180 + 86400 }];
    expect(aggregateCandles(sessions, 43200, true).map(c => c.time)).toEqual([180, 86580]);
  });
  it('uses supported Binance source resolutions for 45m and 3h', () => {
    expect(cryptoSourceInterval('45m')).toBe('15m');
    expect(cryptoSourceInterval('3h')).toBe('1h');
  });
});

describe('selected-timeframe percentage baseline', () => {
  it('uses current intraday candle open, not 24-hour change', () => {
    expect(detailChangeReference(candles, '3m', 80)).toBe(111);
    expect((112 - Number(detailChangeReference(candles, '3m', 80))) / 111 * 100).toBeCloseTo(0.9009009);
  });
  it('preserves daily stock previous close and period-start references', () => {
    expect(detailChangeReference(candles, '1D', 80)).toBe(80);
    expect(detailChangeReference(candles, '5Y')).toBe(100);
    expect(detailChangeReference(candles, '1M')).toBe(100);
    expect(detailChangeReference(candles, '1M', undefined, true)).toBe(111);
    expect(detailChangeReference([], '1m')).toBeNull();
  });
});

describe('live tick candle rolling', () => {
  const last = { time: 1000, open: 50, high: 55, low: 48, close: 52, volume: 10 };
  it('updates the current bucket while the clock is still inside it', () => {
    expect(nextLiveBar(last, 60, 300, 1150)).toEqual({ time: 1000, open: 50, high: 60, low: 48, close: 60 });
    expect(nextLiveBar(last, 45, 300, 1199)).toEqual({ time: 1000, open: 50, high: 55, low: 45, close: 45 });
  });
  it('starts a new candle once the clock enters the next bucket', () => {
    expect(nextLiveBar(last, 60, 300, 1300)).toEqual({ time: 1200, open: 60, high: 60, low: 60, close: 60 });
    expect(nextLiveBar(last, 60, 300, 1900)).toEqual({ time: 1800, open: 60, high: 60, low: 60, close: 60 });
  });
});

describe('stock session live candles', () => {
  const sec = (date: string) => Date.parse(date) / 1000;
  const open = sec('2026-10-23T03:45:00Z');
  const last = { time: open, open: 100, high: 104, low: 99, close: 102, volume: 10 };
  it.each(['2026-10-23T03:44:59Z', '2026-10-23T10:00:00Z', '2026-10-23T12:00:00Z', '2026-10-25T04:00:00Z', '2026-10-20T04:00:00Z'])(
    'does not add or mutate a stock bar outside a trading session: %s', date => {
      expect(nextLiveBar(last, 120, 300, sec(date), 'IN')).toBeNull();
    });
  it('keeps the Indian hourly candle at 09:15 IST until 10:15 IST', () => {
    expect(nextLiveBar(last, 105, 3600, sec('2026-10-23T04:00:00Z'), 'IN'))
      .toEqual({ time: open, open: 100, high: 105, low: 99, close: 105 });
    expect(nextLiveBar(last, 106, 3600, sec('2026-10-23T04:45:00Z'), 'IN')?.time).toBe(open + 3600);
  });
  it.each([['2026-10-23T13:30:00Z', '2026-10-23T14:00:00Z'], ['2026-11-02T14:30:00Z', '2026-11-02T15:00:00Z']])(
    'aligns US hourly bars to its DST-aware open %s', (start, now) => {
      expect(nextLiveBar({ ...last, time: sec(start) }, 105, 3600, sec(now), 'US')?.time).toBe(sec(start));
    });
  it('preserves new candle open and extrema across successive ticks', () => {
    const first = nextLiveBar(last, 110, 300, open + 300, 'IN');
    expect(first).toEqual({ time: open + 300, open: 110, high: 110, low: 110, close: 110 });
    if (!first) throw new Error('Expected open-session candle');
    const second = nextLiveBar({ ...first, volume: 0 }, 115, 300, open + 310, 'IN');
    if (!second) throw new Error('Expected second tick');
    expect(nextLiveBar({ ...second, volume: 0 }, 108, 300, open + 320, 'IN'))
      .toEqual({ time: open + 300, open: 110, high: 115, low: 108, close: 108 });
  });
  it('does not apply a delayed tick to a future history bar', () => {
    expect(nextLiveBar(last, 120, 300, open - 1)).toBeNull();
  });
});
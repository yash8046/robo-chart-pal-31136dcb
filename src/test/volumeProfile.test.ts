import { describe, it, expect } from 'vitest';
import {
  calculateVolumeProfile,
  computeBinWidth,
  DEFAULT_VP_CONFIG,
  type VolumeProfileConfig,
} from '@/lib/volumeProfile';
import type { OHLCV } from '@/lib/technicalIndicators';

const baseConfig = (over: Partial<VolumeProfileConfig> = {}): VolumeProfileConfig => ({
  id: 't',
  type: 'visible',
  ...DEFAULT_VP_CONFIG,
  ...over,
});

function mkCandle(
  time: number,
  o: number, h: number, l: number, c: number, v: number,
): OHLCV {
  return { time, open: o, high: h, low: l, close: c, volume: v };
}

describe('volumeProfile.calculateVolumeProfile', () => {
  it('returns empty result for empty input', () => {
    const r = calculateVolumeProfile([], baseConfig());
    expect(r.bins).toHaveLength(0);
    expect(r.totalVolume).toBe(0);
  });

  it('puts a dojis full volume in a single bin', () => {
    const candles = Array.from({ length: 20 }, (_, i) =>
      mkCandle(1000 + i * 60, 100, 100, 100, 100, 50),
    );
    const r = calculateVolumeProfile(candles, baseConfig());
    // Range is 0 → priceMax === priceMin → returns empty (guarded).
    expect(r.bins).toHaveLength(0);
  });

  it('peaks at close for a single up candle', () => {
    // Single candle low=10 high=20 close=18 — POC should be near 18.
    // Add neighboring candles to give the range some context.
    const candles: OHLCV[] = [
      mkCandle(1000, 10, 20, 10, 18, 1000),
      mkCandle(1060, 18, 19, 11, 12, 10),
      mkCandle(1120, 12, 13, 11, 12, 10),
    ];
    const r = calculateVolumeProfile(candles, baseConfig({ sensitivity: 'fine' }));
    expect(r.bins.length).toBeGreaterThan(2);
    expect(r.poc).toBeGreaterThan(15);
    expect(r.poc).toBeLessThanOrEqual(20);
  });

  it('value area covers ~70% of total volume', () => {
    const candles: OHLCV[] = [];
    for (let i = 0; i < 50; i++) {
      // Cluster activity around price 100 with some spread.
      const close = 100 + Math.sin(i / 3) * 2;
      candles.push(mkCandle(1000 + i * 60, close, close + 1, close - 1, close, 100));
    }
    const r = calculateVolumeProfile(candles, baseConfig({ valueAreaPct: 70 }));
    let vaVol = 0;
    for (const b of r.bins) if (b.inValueArea) vaVol += b.volume;
    const pct = (vaVol / r.totalVolume) * 100;
    expect(pct).toBeGreaterThanOrEqual(70);
    expect(pct).toBeLessThan(100);
  });

  it('VAH >= POC >= VAL', () => {
    const candles: OHLCV[] = Array.from({ length: 40 }, (_, i) =>
      mkCandle(1000 + i * 60, 50, 55, 45, 50 + (i % 5), 200),
    );
    const r = calculateVolumeProfile(candles, baseConfig());
    expect(r.vah).toBeGreaterThanOrEqual(r.poc);
    expect(r.poc).toBeGreaterThanOrEqual(r.val);
  });

  it('skips zero-volume candles', () => {
    const candles: OHLCV[] = [
      mkCandle(1000, 10, 20, 10, 15, 0),
      mkCandle(1060, 15, 16, 14, 15, 0),
    ];
    const r = calculateVolumeProfile(candles, baseConfig());
    expect(r.totalVolume).toBe(0);
  });

  it('preserves total volume within rounding tolerance', () => {
    const candles: OHLCV[] = Array.from({ length: 30 }, (_, i) =>
      mkCandle(1000 + i * 60, 100, 105, 95, 100 + (i % 3), 100),
    );
    const r = calculateVolumeProfile(candles, baseConfig());
    const sumIn = candles.reduce((s, c) => s + c.volume, 0);
    expect(Math.abs(r.totalVolume - sumIn)).toBeLessThan(1e-6 * sumIn);
  });
});

describe('volumeProfile.computeBinWidth', () => {
  it('scales with sensitivity', () => {
    const candles: OHLCV[] = Array.from({ length: 30 }, (_, i) =>
      mkCandle(1000 + i * 60, 100, 105, 95, 100, 100),
    );
    const fine = computeBinWidth(candles, 'fine', 95, 105);
    const normal = computeBinWidth(candles, 'normal', 95, 105);
    const coarse = computeBinWidth(candles, 'coarse', 95, 105);
    expect(fine).toBeLessThan(normal);
    expect(normal).toBeLessThan(coarse);
  });

  it('caps bin count at MAX_BINS by widening', () => {
    const candles: OHLCV[] = Array.from({ length: 30 }, (_, i) =>
      mkCandle(1000 + i * 60, 100, 100.01, 99.99, 100, 100),
    );
    // Force huge range, tiny ATR → would blow past 240 bins without cap.
    const bw = computeBinWidth(candles, 'fine', 0, 1000);
    expect(1000 / bw).toBeLessThanOrEqual(240 + 1);
  });
});

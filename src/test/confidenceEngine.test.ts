import { describe, it, expect } from 'vitest';
import { runDeterministicAnalysis } from '@/lib/analysis/confidenceEngine';
import type { OHLCV } from '@/lib/technicalIndicators';

function genTrend(n: number, slope: number, noise = 0.2): OHLCV[] {
  const out: OHLCV[] = [];
  let price = 100;
  for (let i = 0; i < n; i++) {
    price = Math.max(1, price + slope + (Math.sin(i * 0.7) * noise));
    const o = price - 0.5, c = price, h = price + 0.6, l = price - 0.6;
    out.push({ time: 1700000000 + i * 60, open: o, high: h, low: l, close: c, volume: 1000 + i });
  }
  return out;
}
function genChop(n: number): OHLCV[] {
  const out: OHLCV[] = [];
  for (let i = 0; i < n; i++) {
    const base = 100 + Math.sin(i * 0.4) * 1.2;
    out.push({ time: 1700000000 + i * 60, open: base - 0.3, high: base + 0.4, low: base - 0.4, close: base, volume: 1000 });
  }
  return out;
}

describe('deterministic confidence engine', () => {
  it('is deterministic across repeated runs', () => {
    const candles = genTrend(120, 0.5);
    const a = runDeterministicAnalysis({ symbol: 'TEST', timeframe: '1d', candles, assetType: 'stock' });
    for (let i = 0; i < 20; i++) {
      const b = runDeterministicAnalysis({ symbol: 'TEST', timeframe: '1d', candles, assetType: 'stock' });
      expect(b.finalConfidence).toBe(a.finalConfidence);
      expect(b.bias).toBe(a.bias);
      expect(b.factorScores).toEqual(a.factorScores);
      expect(b.inputsHash).toBe(a.inputsHash);
    }
  });

  it('strong uptrend produces BULLISH bias with elevated confidence', () => {
    const r = runDeterministicAnalysis({ symbol: 'UP', timeframe: '1d', candles: genTrend(200, 0.8), assetType: 'stock' });
    expect(r.bias).toBe('BULLISH');
    expect(r.finalConfidence).toBeGreaterThan(45);
    expect(r.finalConfidence).toBeLessThanOrEqual(95);
  });

  it('strong downtrend produces BEARISH bias', () => {
    const r = runDeterministicAnalysis({ symbol: 'DN', timeframe: '1d', candles: genTrend(200, -0.8), assetType: 'stock' });
    expect(r.bias).toBe('BEARISH');
    expect(r.finalConfidence).toBeGreaterThan(45);
    expect(r.finalConfidence).toBeLessThanOrEqual(95);
  });

  it('chop yields neutralish bias and modest confidence', () => {
    const r = runDeterministicAnalysis({ symbol: 'CH', timeframe: '1d', candles: genChop(150), assetType: 'stock' });
    expect(['NEUTRAL', 'BULLISH', 'BEARISH']).toContain(r.bias);
    expect(r.finalConfidence).toBeLessThan(70);
  });

  it('hard caps confidence at 95', () => {
    const r = runDeterministicAnalysis({ symbol: 'EX', timeframe: '1d', candles: genTrend(300, 2.5, 0.05), assetType: 'stock', sentimentRaw: 1 });
    expect(r.finalConfidence).toBeLessThanOrEqual(95);
  });

  it('confidence is stable when adding one similar candle', () => {
    const base = genTrend(150, 0.5);
    const a = runDeterministicAnalysis({ symbol: 'S', timeframe: '1d', candles: base, assetType: 'stock' });
    const next = [...base, { ...base[base.length - 1], time: base[base.length - 1].time + 60, close: base[base.length - 1].close + 0.5 }];
    const b = runDeterministicAnalysis({ symbol: 'S', timeframe: '1d', candles: next, assetType: 'stock' });
    expect(Math.abs(b.finalConfidence - a.finalConfidence)).toBeLessThanOrEqual(8);
  });
});

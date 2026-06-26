import { describe, it, expect } from 'vitest';
import { detectBOS, detectCHoCH } from '@/lib/smcDetector';
import type { SmcAdvanced, SmcCandle } from '@/lib/smcTypes';

const adv = (over: Partial<SmcAdvanced> = {}): SmcAdvanced =>
  ({
    bosSensitivity: 'med',
    bosConfirmation: 'close',
    chochConfirmation: 'close',
    fvgMinSizePct: 0.05,
    fvgFillTracking: true,
    eqhMinDistPct: 0.1,
    eqlMinDistPct: 0.1,
    ...(over as object),
  } as unknown as SmcAdvanced);

// Build a series with a clear swing high at index 3, then a closed break.
function series(): SmcCandle[] {
  // lookback=3 for 'med' sensitivity → need ≥3 bars on each side of pivot
  // Construct 11 bars: rising→peak→falling→break
  const base: Array<[number, number, number, number]> = [
    [10, 11, 9, 10],   // 0
    [10, 12, 10, 11],  // 1
    [11, 13, 10, 12],  // 2
    [12, 20, 11, 13],  // 3 (swing high pivot at high=20)
    [13, 14, 12, 12],  // 4
    [12, 13, 11, 11],  // 5
    [11, 12, 10, 10],  // 6 (confirms pivot - 3 bars right)
    [10, 12, 10, 11],  // 7
    [11, 15, 10, 14],  // 8
    [14, 22, 13, 21],  // 9 closes 21 > swing high 20 → BOS bull
  ];
  return base.map(([o, h, l, c], i) => ({
    time: 1700000000 + i * 60,
    open: o, high: h, low: l, close: c, volume: 100,
  }));
}

describe('SMC Phase 2 — BOS/CHoCH repaint hardening', () => {
  it('detects BOS on a closed breaking candle (close mode)', () => {
    const c = series();
    const bos = detectBOS(c, adv({ bosConfirmation: 'close' }));
    // last bar is dropped by closedOnly, so we add one more flat bar so the breaking bar is "closed"
    const withCloser: SmcCandle[] = [...c, { ...c[c.length - 1], time: c[c.length - 1].time + 60 }];
    const bos2 = detectBOS(withCloser, adv({ bosConfirmation: 'close' }));
    expect(bos.length).toBe(0); // live bar shouldn't repaint
    expect(bos2.length).toBeGreaterThan(0);
    expect(bos2[0].kind).toBe('bull');
  });

  it('does not flip BOS based on the live (in-progress) bar', () => {
    const c = series();
    // Mutate live bar to a non-breaking close
    const mutated = [...c];
    mutated[mutated.length - 1] = { ...mutated[mutated.length - 1], close: 12, high: 13 };
    const bos = detectBOS(mutated, adv({ bosConfirmation: 'close' }));
    expect(bos.length).toBe(0);
  });

  it('wick mode triggers on wick break of closed bars', () => {
    const c = series();
    // remove final bar so we test wick on closed bars only
    const closed = c.slice(0, -1);
    // ensure a closed bar's high exceeds swing high
    closed[closed.length - 1] = { ...closed[closed.length - 1], high: 25 };
    // add a live bar so closedOnly(wick) still includes everything; wick mode returns full array
    const withLive: SmcCandle[] = [...closed, { ...closed[closed.length - 1], time: closed[closed.length - 1].time + 60 }];
    const bos = detectBOS(withLive, adv({ bosConfirmation: 'wick' }));
    expect(bos.length).toBeGreaterThan(0);
  });

  it('CHoCH fires when bullish trend flips bearish', () => {
    // bullish BOS, then a bearish break of a new swing low → CHoCH bear
    const a = series();
    const t0 = a[a.length - 1].time;
    const ext: SmcCandle[] = [
      ...a,
      // keep price elevated so swing-low pivot at idx 13 (low=15) is valid
      { time: t0 + 60,  open: 21, high: 22, low: 19, close: 20, volume: 100 }, // 10
      { time: t0 + 120, open: 20, high: 21, low: 18, close: 19, volume: 100 }, // 11
      { time: t0 + 180, open: 19, high: 20, low: 17, close: 18, volume: 100 }, // 12
      { time: t0 + 240, open: 18, high: 19, low: 15, close: 17, volume: 100 }, // 13 swing-low pivot
      { time: t0 + 300, open: 17, high: 19, low: 16, close: 18, volume: 100 }, // 14
      { time: t0 + 360, open: 18, high: 19, low: 17, close: 18, volume: 100 }, // 15
      { time: t0 + 420, open: 18, high: 19, low: 17, close: 18, volume: 100 }, // 16
      { time: t0 + 480, open: 18, high: 19, low: 10, close: 11, volume: 100 }, // 17 closes below 15
      { time: t0 + 540, open: 11, high: 12, low: 10, close: 11, volume: 100 }, // 18 closer
    ];
    const choch = detectCHoCH(ext, adv());
    expect(choch.some(e => e.kind === 'bear')).toBe(true);
  });
});

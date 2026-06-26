// Smart Money Concepts — pure client-side detection.
// All functions accept the OHLCV shape used elsewhere in the app and run
// synchronously on the last MAX_CANDLES bars. No DOM, no React, no I/O.

import type {
  BOSEvent, CHoCHEvent, EqualLevel, FVGZone, OrderBlockZone,
  SmcAdvanced, SmcCandle, SmcResult, SmcToggles, SwingPoint,
} from './smcTypes';

const MAX_CANDLES = 1000;

// Re-export the isolated Liquidity Sweep API so callers can use one entry point.
export {
  detectLiquiditySweep,
  resolveSweepConfig,
  clearLiquiditySweepCache,
  type SweepConfig,
  type SweepMode,
  type SweepDirectionFilter,
} from './liquiditySweepDetector';

const sensitivityToLookback = (s: SmcAdvanced['bosSensitivity']) =>
  s === 'low' ? 5 : s === 'high' ? 2 : 3;

// ─── Swings (fractal pivots) ────────────────────────────────────────────────
export function detectSwings(candles: SmcCandle[], lookback = 3): SwingPoint[] {
  const out: SwingPoint[] = [];
  for (let i = lookback; i < candles.length - lookback; i++) {
    const c = candles[i];
    let isHigh = true, isLow = true;
    for (let k = 1; k <= lookback; k++) {
      if (candles[i - k].high >= c.high || candles[i + k].high >= c.high) isHigh = false;
      if (candles[i - k].low  <= c.low  || candles[i + k].low  <= c.low ) isLow = false;
      if (!isHigh && !isLow) break;
    }
    if (isHigh) out.push({ index: i, time: c.time, price: c.high, kind: 'high' });
    if (isLow)  out.push({ index: i, time: c.time, price: c.low,  kind: 'low'  });
  }
  return out;
}

// ─── BOS + CHoCH (paired pass over swings) ──────────────────────────────────
function detectStructure(
  candles: SmcCandle[],
  swings: SwingPoint[],
  mode: SmcAdvanced['bosConfirmation'] = 'close',
) {
  const bos: BOSEvent[] = [];
  const choch: CHoCHEvent[] = [];
  if (!candles.length || swings.length < 1) return { bos, choch };

  // Walk candles; maintain trend direction + last unbroken swing high/low.
  let trend: 'bull' | 'bear' | null = null;
  let lastSwingHigh: SwingPoint | null = null;
  let lastSwingLow: SwingPoint | null = null;
  let si = 0;

  for (let i = 0; i < candles.length; i++) {
    // Promote swings whose index <= i (confirmed by lookback).
    while (si < swings.length && swings[si].index <= i) {
      const s = swings[si];
      if (s.kind === 'high') lastSwingHigh = s;
      else lastSwingLow = s;
      si++;
    }
    const c = candles[i];
    const upRef = mode === 'wick' ? c.high : c.close;
    const dnRef = mode === 'wick' ? c.low  : c.close;

    if (lastSwingHigh && upRef > lastSwingHigh.price) {
      const ev = {
        id: `bos-${i}-bull`, time: c.time, price: lastSwingHigh.price, strength: 'med' as const,
      };
      if (trend === 'bear') choch.push({ ...ev, id: `choch-${i}-bull`, kind: 'bull' });
      else                  bos.push({ ...ev, kind: 'bull' });
      trend = 'bull';
      lastSwingHigh = null; // consumed
    }
    if (lastSwingLow && dnRef < lastSwingLow.price) {
      const ev = {
        id: `bos-${i}-bear`, time: c.time, price: lastSwingLow.price, strength: 'med' as const,
      };
      if (trend === 'bull') choch.push({ ...ev, id: `choch-${i}-bear`, kind: 'bear' });
      else                  bos.push({ ...ev, kind: 'bear' });
      trend = 'bear';
      lastSwingLow = null;
    }
  }
  return { bos, choch };
}

export function detectBOS(candles: SmcCandle[], adv: SmcAdvanced): BOSEvent[] {
  const mode = adv.bosConfirmation ?? 'close';
  const arr = closedOnly(candles, mode);
  const swings = detectSwings(arr, sensitivityToLookback(adv.bosSensitivity));
  return detectStructure(arr, swings, mode).bos;
}
export function detectCHoCH(candles: SmcCandle[], adv: SmcAdvanced): CHoCHEvent[] {
  const mode = adv.chochConfirmation ?? adv.bosConfirmation ?? 'close';
  const arr = closedOnly(candles, mode);
  const swings = detectSwings(arr, sensitivityToLookback(adv.bosSensitivity));
  return detectStructure(arr, swings, mode).choch;
}

/** When confirmation === 'close' (default), drop the last bar so an in-progress
 *  candle can't repaint structure breaks on the next tick. */
function closedOnly(candles: SmcCandle[], conf: SmcAdvanced['bosConfirmation']): SmcCandle[] {
  const mode = conf ?? 'close';
  if (mode === 'wick') return candles;
  return candles.length > 1 ? candles.slice(0, -1) : candles;
}

// ─── FVG (3-candle imbalance) ───────────────────────────────────────────────
export function detectFVG(candles: SmcCandle[], adv: SmcAdvanced): FVGZone[] {
  const out: FVGZone[] = [];
  const minPct = adv.fvgMinSizePct / 100;
  const lastTime = candles[candles.length - 1]?.time ?? 0;
  for (let i = 2; i < candles.length; i++) {
    const a = candles[i - 2], c = candles[i];
    const mid = (a.high + a.low) / 2;
    if (c.low > a.high) {
      const size = (c.low - a.high) / mid;
      if (size >= minPct) out.push(makeFVG('bull', i - 2, candles, a.high, c.low, lastTime));
    } else if (c.high < a.low) {
      const size = (a.low - c.high) / mid;
      if (size >= minPct) out.push(makeFVG('bear', i - 2, candles, c.high, a.low, lastTime));
    }
  }
  // Mitigation + optional fill tracking.
  const trackFill = adv.fvgFillTracking !== false; // default ON
  for (const z of out) {
    const height = Math.max(1e-9, z.priceTop - z.priceBottom);
    let maxFill = 0;
    for (let j = 0; j < candles.length; j++) {
      if (candles[j].time <= z.startTime) continue;
      const lo = Math.min(candles[j].open, candles[j].close);
      const hi = Math.max(candles[j].open, candles[j].close);
      if (trackFill) {
        // How much of the gap has been eaten so far?
        const overlap = Math.max(0, Math.min(hi, z.priceTop) - Math.max(lo, z.priceBottom));
        if (overlap > 0) maxFill = Math.max(maxFill, overlap / height);
      }
      if (z.kind === 'bull' && lo <= z.priceBottom) { z.endTime = candles[j].time; z.mitigated = true; break; }
      if (z.kind === 'bear' && hi >= z.priceTop)    { z.endTime = candles[j].time; z.mitigated = true; break; }
    }
    if (trackFill) {
      z.fillPct = Math.min(1, maxFill);
      z.filled = z.mitigated ? 'full' : maxFill >= 0.25 ? 'partial' : 'none';
    }
  }
  return out;
}
function makeFVG(kind: 'bull' | 'bear', startIdx: number, candles: SmcCandle[], bottom: number, top: number, lastTime: number): FVGZone {
  return {
    id: `fvg-${kind}-${startIdx}`,
    kind,
    startTime: candles[startIdx].time,
    endTime: lastTime,
    priceTop: top,
    priceBottom: bottom,
    mitigated: false,
  };
}

// ─── Liquidity Sweep ────────────────────────────────────────────────────────
export function detectLiquiditySweeps(candles: SmcCandle[], adv: SmcAdvanced): import('./smcTypes').SweepEvent[] {
  const out: import('./smcTypes').SweepEvent[] = [];
  const buffer = 0.0003; // 0.03%
  const swings = detectSwings(candles, sensitivityToLookback(adv.bosSensitivity));
  const highs = swings.filter(s => s.kind === 'high');
  const lows  = swings.filter(s => s.kind === 'low');
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    for (const sh of highs) {
      if (sh.index >= i) continue;
      const thresh = sh.price * (1 + buffer);
      if (c.high > thresh && c.close < sh.price) {
        out.push({ id: `sw-h-${i}`, kind: 'high', time: c.time, price: c.high });
        break;
      }
    }
    for (const sl of lows) {
      if (sl.index >= i) continue;
      const thresh = sl.price * (1 - buffer);
      if (c.low < thresh && c.close > sl.price) {
        out.push({ id: `sw-l-${i}`, kind: 'low', time: c.time, price: c.low });
        break;
      }
    }
  }
  return out;
}

// ─── Equal Highs / Lows ─────────────────────────────────────────────────────
export function detectEqualHighsLows(candles: SmcCandle[], adv: SmcAdvanced): EqualLevel[] {
  const out: EqualLevel[] = [];
  // Honor per-side tolerance from settings; fall back to a sane 0.05%.
  const eqhTol = Math.max(0.0001, (adv.eqhMinDistPct ?? 0.05) / 100);
  const eqlTol = Math.max(0.0001, (adv.eqlMinDistPct ?? 0.05) / 100);
  const eqhEnabled = adv.eqhEnabled !== false;
  const eqlEnabled = adv.eqlEnabled !== false;
  const swings = detectSwings(candles, sensitivityToLookback(adv.bosSensitivity)).slice(-50);
  const grouped = (kind: 'high' | 'low', tol: number) => {
    const arr = swings.filter(s => s.kind === kind);
    const used = new Set<number>();
    for (let i = 0; i < arr.length; i++) {
      if (used.has(i)) continue;
      const matches = [arr[i]];
      for (let j = i + 1; j < arr.length; j++) {
        if (Math.abs(arr[j].price - arr[i].price) / arr[i].price <= tol) {
          matches.push(arr[j]); used.add(j);
        }
      }
      if (matches.length >= 2) {
        out.push({
          id: `eq-${kind}-${arr[i].index}`,
          kind: kind === 'high' ? 'eqh' : 'eql',
          price: matches.reduce((s, m) => s + m.price, 0) / matches.length,
          startTime: matches[0].time,
          endTime: matches[matches.length - 1].time,
        });
      }
    }
  };
  if (eqhEnabled) grouped('high', eqhTol);
  if (eqlEnabled) grouped('low', eqlTol);
  return out.slice(0, 12);
}

// ─── Order Blocks ───────────────────────────────────────────────────────────
export function detectOrderBlocks(candles: SmcCandle[], adv: SmcAdvanced): OrderBlockZone[] {
  const structCandles = closedOnly(candles, adv.bosConfirmation);
  const swings = detectSwings(structCandles, sensitivityToLookback(adv.bosSensitivity));
  const structure = detectStructure(structCandles, swings, adv.bosConfirmation);
  const out: OrderBlockZone[] = [];
  const lastTime = candles[candles.length - 1]?.time ?? 0;
  const allBreaks = [...structure.bos, ...structure.choch];
  for (const ev of allBreaks) {
    const breakIdx = candles.findIndex(c => c.time === ev.time);
    if (breakIdx < 1) continue;
    const wantBearCandle = ev.kind === 'bull'; // bullish break preceded by bearish OB
    for (let k = breakIdx - 1; k >= Math.max(0, breakIdx - 12); k--) {
      const cc = candles[k];
      const isBear = cc.close < cc.open;
      const isBull = cc.close > cc.open;
      if ((wantBearCandle && isBear) || (!wantBearCandle && isBull)) {
        const top = Math.max(cc.open, cc.close);
        const bottom = Math.min(cc.open, cc.close);
        out.push({
          id: `ob-${ev.kind}-${k}`,
          kind: ev.kind,
          startTime: cc.time,
          endTime: lastTime,
          priceTop: top,
          priceBottom: bottom,
          mitigated: false,
          breaker: false,
        });
        break;
      }
    }
  }
  // Mitigation + breaker conversion:
  //   - Bullish OB violated when a later candle CLOSES below its bottom → flips to bearish breaker.
  //   - Bearish OB violated when a later candle CLOSES above its top    → flips to bullish breaker.
  for (const z of out) {
    for (let j = 0; j < candles.length; j++) {
      if (candles[j].time <= z.startTime) continue;
      const close = candles[j].close;
      if (z.kind === 'bull' && close < z.priceBottom) {
        z.mitigated = true; z.breaker = true; z.kind = 'bear';
        z.endTime = lastTime; // keep extending — it's now an active breaker
        break;
      }
      if (z.kind === 'bear' && close > z.priceTop) {
        z.mitigated = true; z.breaker = true; z.kind = 'bull';
        z.endTime = lastTime;
        break;
      }
    }
  }
  return out;
}

// ─── Orchestrator ───────────────────────────────────────────────────────────
import { runSweepPipeline } from './smcSweepPipeline';

export function runSmc(
  candlesIn: SmcCandle[],
  toggles: SmcToggles,
  advanced: SmcAdvanced,
  timeframe = '1H',
): SmcResult {
  const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const candles = candlesIn.length > MAX_CANDLES ? candlesIn.slice(-MAX_CANDLES) : candlesIn;
  // Structure runs on closed candles to prevent live-bar repaint.
  const structCandles = closedOnly(candles, advanced.bosConfirmation);
  const swings = detectSwings(structCandles, sensitivityToLookback(advanced.bosSensitivity));
  const structure = detectStructure(structCandles, swings, advanced.bosConfirmation);
  const fvg = toggles.fvg ? detectFVG(candles, advanced) : [];
  const ob = (toggles.obBull || toggles.obBear)
    ? detectOrderBlocks(candles, advanced).filter(o => (o.kind === 'bull' ? toggles.obBull : toggles.obBear))
    : [];
  const equal = toggles.equalHL ? detectEqualHighsLows(candles, advanced) : [];

  let sweep: import('./smcTypes').SweepEvent[] = [];
  if (toggles.sweep) {
    const ctxFvg = fvg.length ? fvg : detectFVG(candles, advanced);
    const ctxOb  = ob.length  ? ob  : detectOrderBlocks(candles, advanced);
    const piped = runSweepPipeline(candles, {
      timeframe,
      advanced,
      bos: structure.bos,
      choch: structure.choch,
      equal: equal.length ? equal : detectEqualHighsLows(candles, advanced),
      fvg: ctxFvg,
      ob: ctxOb,
    });
    sweep = piped.sweeps;
  }

  // Confidence + weak-signal filter (applies to sweep events that carry a score).
  const minConf = Math.max(0, Math.min(100, advanced.minConfidence ?? 0));
  if (minConf > 0) sweep = sweep.filter(s => (s.confidence ?? 50) >= minConf);
  if (advanced.ignoreWeak) sweep = sweep.filter(s => s.tier !== 'D' && s.tier !== 'C');
  if (advanced.onlyHighProb) sweep = sweep.filter(s => s.tier === 'A');

  const result: SmcResult = {
    bos: toggles.bos ? structure.bos : [],
    choch: toggles.choch ? structure.choch : [],
    fvg,
    sweep,
    equal,
    ob,
    computedAt: Date.now(),
    ms: 0,
  };

  if (advanced.autoCleanOldSignals) {
    // Hide fully-filled FVGs and mitigated OBs — but keep breakers (they're still tradable structure).
    result.fvg = result.fvg.filter(z => !z.mitigated);
    result.ob = result.ob.filter(z => !z.mitigated || z.breaker);
  }
  if (advanced.fvgAutoHideFilled) {
    result.fvg = result.fvg.filter(z => z.filled !== 'full');
  }

  // Cap zones (keep newest). Sweeps are already capped by pipeline.
  const cap = Math.max(2, advanced.maxZones);
  if (result.fvg.length > cap) result.fvg = result.fvg.slice(-cap);
  if (result.ob.length > cap)  result.ob  = result.ob.slice(-cap);

  // Hard structure caps from settings
  const bosMax = advanced.bosMax ?? 10;
  const chochMax = advanced.chochMax ?? 8;
  if (result.bos.length > bosMax) result.bos = result.bos.slice(-bosMax);
  if (result.choch.length > chochMax) result.choch = result.choch.slice(-chochMax);

  result.ms = Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0));
  return result;
}

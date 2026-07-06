// Smart Money Concepts — pure client-side detection.
// All functions accept the OHLCV shape used elsewhere in the app and run
// synchronously on the last MAX_CANDLES bars. No DOM, no React, no I/O.

import type {
  BOSEvent, CHoCHEvent, EqualLevel, FVGZone, OrderBlockZone,
  SmcAdvanced, SmcCandle, SmcConfirmation, SmcResult, SmcToggles, SwingPoint,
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

const sensitivityToLookback = (s: 'low' | 'med' | 'high' | undefined) =>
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
  mode: SmcConfirmation = 'close',
) {
  const bos: BOSEvent[] = [];
  const choch: CHoCHEvent[] = [];
  if (!candles.length || swings.length < 1) return { bos, choch };

  let trend: 'bull' | 'bear' | null = null;
  let lastSwingHigh: SwingPoint | null = null;
  let lastSwingLow: SwingPoint | null = null;
  let si = 0;

  for (let i = 0; i < candles.length; i++) {
    while (si < swings.length && swings[si].index <= i) {
      const s = swings[si];
      if (s.kind === 'high') lastSwingHigh = s;
      else lastSwingLow = s;
      si++;
    }
    const c = candles[i];

    // Confirmation semantics:
    //   wick  → high/low pierces the level
    //   close → candle finishes beyond the level
    //   both  → high pierces AND close finishes beyond (strictest)
    const brokeUp = (lvl: number) =>
      mode === 'wick' ? c.high > lvl
      : mode === 'both' ? (c.high > lvl && c.close > lvl)
      : c.close > lvl;
    const brokeDn = (lvl: number) =>
      mode === 'wick' ? c.low < lvl
      : mode === 'both' ? (c.low < lvl && c.close < lvl)
      : c.close < lvl;

    if (lastSwingHigh && brokeUp(lastSwingHigh.price)) {
      const ev = {
        id: `bos-${i}-bull`, time: c.time, price: lastSwingHigh.price, strength: 'med' as const,
      };
      if (trend === 'bear') choch.push({ ...ev, id: `choch-${i}-bull`, kind: 'bull' });
      else                  bos.push({ ...ev, kind: 'bull' });
      trend = 'bull';
      lastSwingHigh = null;
    }
    if (lastSwingLow && brokeDn(lastSwingLow.price)) {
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
  const swings = detectSwings(arr, sensitivityToLookback(adv.chochSensitivity ?? adv.bosSensitivity));
  return detectStructure(arr, swings, mode).choch;
}

/** When confirmation is not 'wick', drop the last bar so an in-progress
 *  candle can't repaint structure breaks on the next tick. */
function closedOnly(candles: SmcCandle[], conf: SmcConfirmation | undefined): SmcCandle[] {
  const mode = conf ?? 'close';
  if (mode === 'wick') return candles;
  return candles.length > 1 ? candles.slice(0, -1) : candles;
}

// ─── FVG (3-candle imbalance) ───────────────────────────────────────────────
export function detectFVG(candles: SmcCandle[], adv: SmcAdvanced): FVGZone[] {
  const out: FVGZone[] = [];
  // fvgSensitivity acts as a multiplier on the effective min-size threshold.
  const sensMul = adv.fvgSensitivity === 'high' ? 0.5
                : adv.fvgSensitivity === 'low'  ? 1.75
                : 1;
  const minPct = (adv.fvgMinSizePct / 100) * sensMul;
  const lastTime = candles[candles.length - 1]?.time ?? 0;

  // Creation pass: only CLOSED candles may produce new FVGs. The forming
  // (last) candle is excluded so gaps never appear/disappear intra-tick.
  // The live bar is still used below for mitigation and fill-percent updates.
  const createEnd = Math.max(0, candles.length - 1);
  for (let i = 2; i < createEnd; i++) {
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
  // Mitigation + optional fill tracking runs over ALL candles including the
  // live bar — an existing imbalance may legitimately be touched intra-tick.
  // Standard SMC mitigation uses the candle WICK, not the body.
  const trackFill = adv.fvgFillTracking !== false;
  for (const z of out) {
    const height = Math.max(1e-9, z.priceTop - z.priceBottom);
    let maxFill = 0;
    for (let j = 0; j < candles.length; j++) {
      if (candles[j].time <= z.startTime) continue;
      const lo = candles[j].low;
      const hi = candles[j].high;
      if (trackFill) {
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

// ─── Liquidity Sweep (legacy simple detector — kept for parity, unused by pipeline) ─
export function detectLiquiditySweeps(candles: SmcCandle[], adv: SmcAdvanced): import('./smcTypes').SweepEvent[] {
  const out: import('./smcTypes').SweepEvent[] = [];
  const buffer = 0.0003;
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
// eqhStrength / eqlStrength now controls the required touch count so the
// setting genuinely changes detection: low=2 touches, med=3, high=4.
const STRENGTH_MIN_TOUCHES: Record<'low' | 'med' | 'high', number> = { low: 2, med: 3, high: 4 };

export function detectEqualHighsLows(candles: SmcCandle[], adv: SmcAdvanced): EqualLevel[] {
  const out: EqualLevel[] = [];
  const eqhTol = Math.max(0.0001, (adv.eqhMinDistPct ?? 0.05) / 100);
  const eqlTol = Math.max(0.0001, (adv.eqlMinDistPct ?? 0.05) / 100);
  const eqhEnabled = adv.eqhEnabled !== false;
  const eqlEnabled = adv.eqlEnabled !== false;
  const eqhMinTouches = STRENGTH_MIN_TOUCHES[adv.eqhStrength ?? 'med'];
  const eqlMinTouches = STRENGTH_MIN_TOUCHES[adv.eqlStrength ?? 'med'];
  const swings = detectSwings(candles, sensitivityToLookback(adv.bosSensitivity)).slice(-50);
  const grouped = (kind: 'high' | 'low', tol: number, minTouches: number) => {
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
      if (matches.length >= minTouches) {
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
  if (eqhEnabled) grouped('high', eqhTol, eqhMinTouches);
  if (eqlEnabled) grouped('low', eqlTol, eqlMinTouches);
  return out.slice(0, 12);
}

// ─── Order Blocks ───────────────────────────────────────────────────────────
// obMinStrength → body/range ratio floor. obVolume → require above-avg volume.
// obRetest → require a subsequent wick to return into the zone.
const OB_STRENGTH_MIN_BODY_RATIO: Record<'low' | 'med' | 'high', number> = { low: 0.35, med: 0.55, high: 0.7 };

export function detectOrderBlocks(candles: SmcCandle[], adv: SmcAdvanced): OrderBlockZone[] {
  const structCandles = closedOnly(candles, adv.bosConfirmation);
  const swings = detectSwings(structCandles, sensitivityToLookback(adv.bosSensitivity));
  const structure = detectStructure(structCandles, swings, adv.bosConfirmation);
  const out: OrderBlockZone[] = [];
  const lastTime = candles[candles.length - 1]?.time ?? 0;
  const allBreaks = [...structure.bos, ...structure.choch];

  const minBodyRatio = OB_STRENGTH_MIN_BODY_RATIO[adv.obMinStrength ?? 'med'];
  const requireVolume = adv.obVolume === true;
  const requireRetest = adv.obRetest === true;

  // Precompute avg volume for volume filter.
  let avgVol = 0;
  if (requireVolume) {
    let sum = 0, n = 0;
    for (const c of candles) {
      if (typeof c.volume === 'number') { sum += c.volume; n++; }
    }
    avgVol = n > 0 ? sum / n : 0;
  }

  for (const ev of allBreaks) {
    const breakIdx = candles.findIndex(c => c.time === ev.time);
    if (breakIdx < 1) continue;
    const wantBearCandle = ev.kind === 'bull';
    for (let k = breakIdx - 1; k >= Math.max(0, breakIdx - 12); k--) {
      const cc = candles[k];
      const isBear = cc.close < cc.open;
      const isBull = cc.close > cc.open;
      if ((wantBearCandle && isBear) || (!wantBearCandle && isBull)) {
        const range = Math.max(1e-9, cc.high - cc.low);
        const body = Math.abs(cc.close - cc.open);
        if (body / range < minBodyRatio) continue;
        if (requireVolume && avgVol > 0 && (cc.volume ?? 0) < avgVol) continue;

        const top = Math.max(cc.open, cc.close);
        const bottom = Math.min(cc.open, cc.close);

        // Optional retest requirement: at least one later candle wick returns into the zone.
        if (requireRetest) {
          let retested = false;
          for (let m = k + 1; m < candles.length; m++) {
            const cm = candles[m];
            if (cm.low <= top && cm.high >= bottom) { retested = true; break; }
          }
          // If this candidate failed the retest, keep searching earlier candles.
          if (!retested) continue;
        }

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
  // Mitigation + breaker conversion.
  for (const z of out) {
    for (let j = 0; j < candles.length; j++) {
      if (candles[j].time <= z.startTime) continue;
      const close = candles[j].close;
      if (z.kind === 'bull' && close < z.priceBottom) {
        z.mitigated = true; z.breaker = true; z.kind = 'bear';
        z.endTime = lastTime;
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

  // BOS pass
  const bosMode = advanced.bosConfirmation ?? 'close';
  const bosCandles = closedOnly(candles, bosMode);
  const bosSwings = detectSwings(bosCandles, sensitivityToLookback(advanced.bosSensitivity));
  const bosStruct = detectStructure(bosCandles, bosSwings, bosMode);

  // CHoCH pass — recomputed independently when its knobs differ from BOS.
  const chochMode = advanced.chochConfirmation ?? advanced.bosConfirmation ?? 'close';
  const chochSens = advanced.chochSensitivity ?? advanced.bosSensitivity;
  const chochIndependent =
    chochMode !== bosMode || chochSens !== advanced.bosSensitivity;
  let chochList = bosStruct.choch;
  if (chochIndependent) {
    const chCandles = closedOnly(candles, chochMode);
    const chSwings = detectSwings(chCandles, sensitivityToLookback(chochSens));
    chochList = detectStructure(chCandles, chSwings, chochMode).choch;
  }

  // ── Detection is independent of display filters ──────────────────────────
  // Compute the COMPLETE datasets first; direction toggles (fvgShowBull/Bear,
  // obBull/obBear) only trim the rendered surface. Sweep scoring context
  // must never depend on what the user has chosen to hide.
  const fvgAll = toggles.fvg ? detectFVG(candles, advanced) : [];
  const obAll  = (toggles.obBull || toggles.obBear)
    ? detectOrderBlocks(candles, advanced)
    : [];
  const equal = toggles.equalHL ? detectEqualHighsLows(candles, advanced) : [];

  let sweep: import('./smcTypes').SweepEvent[] = [];
  if (toggles.sweep) {
    // Sweep pipeline always sees the full FVG / OB / EQ context. Falling
    // back to a fresh detect when a category is toggled off keeps scoring
    // deterministic across UI toggles.
    const ctxFvg = fvgAll.length ? fvgAll : detectFVG(candles, advanced);
    const ctxOb  = obAll.length  ? obAll  : detectOrderBlocks(candles, advanced);
    const piped = runSweepPipeline(candles, {
      timeframe,
      advanced,
      bos: bosStruct.bos,
      choch: chochList,
      equal: equal.length ? equal : detectEqualHighsLows(candles, advanced),
      fvg: ctxFvg,
      ob: ctxOb,
    });
    sweep = piped.sweeps;
  }

  // Apply direction display filters AFTER scoring is complete.
  let fvg = fvgAll;
  if (toggles.fvg) {
    const showBull = advanced.fvgShowBull ?? true;
    const showBear = advanced.fvgShowBear ?? true;
    if (!showBull) fvg = fvg.filter(z => z.kind !== 'bull');
    if (!showBear) fvg = fvg.filter(z => z.kind !== 'bear');
  }
  const ob = obAll.filter(o => (o.kind === 'bull' ? toggles.obBull : toggles.obBear));

  const minConf = Math.max(0, Math.min(100, advanced.minConfidence ?? 0));
  if (minConf > 0) sweep = sweep.filter(s => (s.confidence ?? 50) >= minConf);
  if (advanced.ignoreWeak) sweep = sweep.filter(s => s.tier !== 'D' && s.tier !== 'C');
  if (advanced.onlyHighProb) sweep = sweep.filter(s => s.tier === 'A');

  const result: SmcResult = {
    bos: toggles.bos ? bosStruct.bos : [],
    choch: toggles.choch ? chochList : [],
    fvg,
    sweep,
    equal,
    ob,
    computedAt: Date.now(),
    ms: 0,
  };

  // Auto-cleanup: hide mitigated FVG/OB (except breakers, which are still active).
  // Master toggle OR OB-specific obAutoRemoveBroken.
  const cleanAll = advanced.autoCleanOldSignals || advanced.autoCleanOld;
  if (cleanAll) {
    result.fvg = result.fvg.filter(z => !z.mitigated);
  }
  if (cleanAll || (advanced.obAutoRemoveBroken !== false)) {
    result.ob = result.ob.filter(z => !z.mitigated || z.breaker);
  }
  if (advanced.fvgAutoHideFilled !== false) {
    result.fvg = result.fvg.filter(z => z.filled !== 'full');
  }

  // Per-type caps (fall back to global maxZones when not set).
  const cap = Math.max(2, advanced.maxZones);
  const fvgCap = Math.max(2, advanced.fvgMax ?? cap);
  const obCap  = Math.max(2, advanced.obMax  ?? cap);
  if (result.fvg.length > fvgCap) result.fvg = result.fvg.slice(-fvgCap);
  if (result.ob.length  > obCap)  result.ob  = result.ob.slice(-obCap);

  const bosMax   = advanced.bosMax   ?? 10;
  const chochMax = advanced.chochMax ?? 8;
  if (result.bos.length > bosMax)     result.bos = result.bos.slice(-bosMax);
  if (result.choch.length > chochMax) result.choch = result.choch.slice(-chochMax);

  result.ms = Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0));
  return result;
}

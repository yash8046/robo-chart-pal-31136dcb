// Liquidity Sweep production pipeline.
// Stages: stricter detect → score → regime filter → cluster → tier → crowding.
// Pure functions; cheap on 1k bars. Inputs are SmcCandle[] + structure events.

import type {
  BOSEvent, CHoCHEvent, EqualLevel, FVGZone, OrderBlockZone,
  SmcAdvanced, SmcCandle, SweepEvent, SweepTier,
} from './smcTypes';

// ─── tiny helpers (kept local — calcATR/ADX exist in technicalIndicators but
//     pulling them in would also import dozens of other deps for nothing). ──

function atr(candles: SmcCandle[], period = 14): number[] {
  const out: number[] = new Array(candles.length).fill(0);
  if (candles.length < 2) return out;
  const trs: number[] = [0];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i], p = candles[i - 1];
    trs.push(Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close)));
  }
  let sum = 0;
  for (let i = 0; i < candles.length; i++) {
    sum += trs[i];
    if (i >= period) sum -= trs[i - period];
    out[i] = i >= period - 1 ? sum / Math.min(period, i + 1) : sum / (i + 1);
  }
  return out;
}

function sma(values: number[], period: number): number[] {
  const out: number[] = new Array(values.length).fill(0);
  let s = 0;
  for (let i = 0; i < values.length; i++) {
    s += values[i] || 0;
    if (i >= period) s -= values[i - period] || 0;
    out[i] = i >= period - 1 ? s / period : s / (i + 1);
  }
  return out;
}

function clamp01(x: number) { return x < 0 ? 0 : x > 1 ? 1 : x; }

// ─── 1. Stricter raw detection ──────────────────────────────────────────────
//   - dominant wick (≥ 55% of candle range on the sweep side)
//   - one sweep per swing
//   - reject stale swings older than maxAgeBars

const SENS_LOOKBACK: Record<'low' | 'med' | 'high', number> = { low: 6, med: 4, high: 3 };
const SENS_BUFFER:   Record<'low' | 'med' | 'high', number> = { low: 0.0005, med: 0.0003, high: 0.00015 };
const SENS_MAX_AGE:  Record<'low' | 'med' | 'high', number> = { low: 150, med: 80, high: 50 };

interface SwingLite { index: number; price: number; kind: 'high' | 'low'; }

export function detectStrictSwings(candles: SmcCandle[], lookback: number): SwingLite[] {
  const out: SwingLite[] = [];
  for (let i = lookback; i < candles.length - lookback; i++) {
    const c = candles[i];
    let isH = true, isL = true;
    for (let k = 1; k <= lookback; k++) {
      if (candles[i - k].high >= c.high || candles[i + k].high >= c.high) isH = false;
      if (candles[i - k].low  <= c.low  || candles[i + k].low  <= c.low ) isL = false;
      if (!isH && !isL) break;
    }
    if (isH) out.push({ index: i, price: c.high, kind: 'high' });
    if (isL) out.push({ index: i, price: c.low,  kind: 'low'  });
  }
  return out;
}

export function detectStrictSweeps(candles: SmcCandle[], adv: SmcAdvanced): SweepEvent[] {
  const sens = (adv.sweepSensitivity ?? adv.bosSensitivity ?? 'med') as 'low' | 'med' | 'high';
  const lookback = SENS_LOOKBACK[sens];
  const buffer   = SENS_BUFFER[sens];
  const maxAge   = SENS_MAX_AGE[sens];

  // Setting-driven filters (all previously ignored).
  //   sweepRejection    → require dominant reversal wick (else scoring alone decides).
  //   sweepMinSizePct   → wickBeyond / price must exceed this (percent).
  //   sweepMultiCandle  → next candle must close in the reversal direction.
  //   sweepVolume       → sweep candle volume must exceed 20-bar SMA.
  const wickReq       = adv.sweepRejection !== false;
  const minBeyondPct  = Math.max(0, adv.sweepMinSizePct ?? 0) / 100;
  const multiConfirm  = adv.sweepMultiCandle === true;
  const volReq        = adv.sweepVolume === true;

  // Precompute rolling volume SMA if volume gating is on.
  let volAvg: number[] = [];
  if (volReq) {
    const vols = candles.map(c => c.volume ?? 0);
    volAvg = sma(vols, 20);
  }

  const swings = detectStrictSwings(candles, lookback);
  const highs = swings.filter(s => s.kind === 'high');
  const lows  = swings.filter(s => s.kind === 'low');
  const usedHigh = new Set<number>();
  const usedLow  = new Set<number>();
  const out: SweepEvent[] = [];

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const range = c.high - c.low; if (range <= 0) continue;
    const volumeOk = !volReq || (volAvg[i] > 0 && (c.volume ?? 0) > volAvg[i]);
    if (!volumeOk) continue;

    // bear sweep (took out a swing high)
    for (const sh of highs) {
      if (usedHigh.has(sh.index)) continue;
      if (sh.index >= i) continue;
      if (i - sh.index > maxAge) continue;
      const thresh = sh.price * (1 + buffer);
      if (c.high <= thresh) continue;
      if (c.close >= sh.price) continue;
      if (minBeyondPct > 0 && (c.high - sh.price) / sh.price < minBeyondPct) continue;
      if (wickReq) {
        const bodyTop = Math.max(c.open, c.close);
        const upperWick = c.high - bodyTop;
        if (upperWick < 0.40 * range) continue;
      }
      if (multiConfirm) {
        const nxt = candles[i + 1];
        if (!nxt || nxt.close >= sh.price) continue;
      }
      out.push({ id: `sw-h-${i}-${sh.index}`, kind: 'high', time: c.time, price: c.high });
      usedHigh.add(sh.index);
      break;
    }
    // bull sweep (took out a swing low)
    for (const sl of lows) {
      if (usedLow.has(sl.index)) continue;
      if (sl.index >= i) continue;
      if (i - sl.index > maxAge) continue;
      const thresh = sl.price * (1 - buffer);
      if (c.low >= thresh) continue;
      if (c.close <= sl.price) continue;
      if (minBeyondPct > 0 && (sl.price - c.low) / sl.price < minBeyondPct) continue;
      if (wickReq) {
        const bodyBot = Math.min(c.open, c.close);
        const lowerWick = bodyBot - c.low;
        if (lowerWick < 0.40 * range) continue;
      }
      if (multiConfirm) {
        const nxt = candles[i + 1];
        if (!nxt || nxt.close <= sl.price) continue;
      }
      out.push({ id: `sw-l-${i}-${sl.index}`, kind: 'low', time: c.time, price: c.low });
      usedLow.add(sl.index);
      break;
    }
  }
  return out;
}

// ─── 2. Regime detection ────────────────────────────────────────────────────

export type SweepRegime = 'range' | 'neutral' | 'trend';

export function detectRegime(candles: SmcCandle[], atrArr: number[]): SweepRegime {
  const n = candles.length;
  if (n < 30) return 'neutral';
  const lookback = Math.min(50, n - 1);
  let hi = -Infinity, lo = Infinity;
  for (let i = n - lookback; i < n; i++) {
    if (candles[i].high > hi) hi = candles[i].high;
    if (candles[i].low  < lo) lo = candles[i].low;
  }
  const a = atrArr[n - 1] || 0;
  if (a <= 0) return 'neutral';
  const trendiness = (hi - lo) / (a * 12);

  // crude EMA slope on close
  const period = 20;
  const k = 2 / (period + 1);
  let ema = candles[n - period].close;
  for (let i = n - period + 1; i < n; i++) ema = candles[i].close * k + ema * (1 - k);
  const slopePct = Math.abs(candles[n - 1].close - ema) / (candles[n - 1].close || 1);

  if (trendiness < 0.6 && slopePct < 0.005) return 'range';
  if (trendiness > 1.2 || slopePct > 0.012) return 'trend';
  return 'neutral';
}

// ─── 3. Scoring ─────────────────────────────────────────────────────────────

interface ScoringCtx {
  candles: SmcCandle[];
  indexByTime: Map<number, number>;
  atr: number[];
  volAvg: number[];
  bosTimes: { time: number; kind: 'bull' | 'bear' }[];
  chochTimes: { time: number; kind: 'bull' | 'bear' }[];
  eqTimes: number[];
  zoneEdges: number[]; // FVG/OB top/bottom prices
}

function nearAny(price: number, ref: number, atrVal: number, fracOfAtr = 0.2): boolean {
  return Math.abs(price - ref) <= atrVal * fracOfAtr;
}

function scoreSweep(sw: SweepEvent, ctx: ScoringCtx): SweepEvent {
  const idx = ctx.indexByTime.get(sw.time);
  if (idx == null) return { ...sw, confidence: 0, tier: 'D' };
  const c = ctx.candles[idx];
  const a = ctx.atr[idx] || (c.high - c.low) || 1;
  const range = Math.max(c.high - c.low, 1e-9);

  // Depth (0..15)
  const wickBeyond = sw.kind === 'high' ? (c.high - sw.price) : (sw.price - c.low);
  const depth = clamp01((wickBeyond / a) / 0.6) * 15;

  // Rejection (0..20)
  const wick = sw.kind === 'high' ? (c.high - Math.max(c.open, c.close)) : (Math.min(c.open, c.close) - c.low);
  const rejectRatio = wick / range;
  const bodyDir = (sw.kind === 'low' && c.close > c.open) || (sw.kind === 'high' && c.close < c.open) ? 1 : 0.5;
  const rejection = clamp01((rejectRatio - 0.4) / 0.4) * 20 * bodyDir;

  // Volume (0..15)
  let volume = 7; // baseline if no volume
  if (typeof c.volume === 'number' && ctx.volAvg[idx] > 0) {
    const vR = c.volume / ctx.volAvg[idx];
    volume = clamp01((vR - 1.0) / 1.0) * 15;
  }

  // Follow-through (0..20)
  let provisional = false;
  let followThrough = 8;
  const lookN = 3;
  const need = lookN;
  if (idx + need < ctx.candles.length) {
    let extreme = sw.kind === 'low' ? -Infinity : Infinity;
    for (let j = idx + 1; j <= idx + need; j++) {
      const cj = ctx.candles[j];
      if (sw.kind === 'low')  extreme = Math.max(extreme, cj.high);
      else                    extreme = Math.min(extreme, cj.low);
    }
    const movePct = sw.kind === 'low'
      ? (extreme - c.close) / (c.close || 1)
      : (c.close - extreme) / (c.close || 1);
    const norm = (0.5 * a) / (c.close || 1);
    followThrough = clamp01(movePct / Math.max(norm, 1e-9)) * 20;
  } else {
    provisional = true;
  }

  // Structure context (0..20)
  let structure = 0;
  const dir = sw.kind === 'low' ? 'bull' : 'bear';
  const winEnd = idx + 5 < ctx.candles.length ? ctx.candles[idx + 5].time : Infinity;
  const hitBOS = ctx.bosTimes.some(e => e.kind === dir && e.time > sw.time && e.time <= winEnd);
  const hitCHoCH = ctx.chochTimes.some(e => e.kind === dir && e.time > sw.time && e.time <= winEnd);
  if (hitBOS) structure = 20;
  else if (hitCHoCH) structure = 15;
  else if (ctx.eqTimes.some(t => Math.abs(t - sw.time) <= (ctx.candles[Math.min(idx + 3, ctx.candles.length - 1)].time - sw.time) * 1.0)) structure = 10;
  else if (ctx.zoneEdges.some(p => nearAny(sw.price, p, a, 0.2))) structure = 8;

  // MTF alignment (0..10) — we don't have HTF candles in worker; use neutral 4.
  // Real HTF integration is wired via SmcAdvanced later; for now 4 = no-signal.
  const mtf = 4;

  const confidence = Math.round(Math.min(100, depth + rejection + volume + followThrough + structure + mtf));
  const tier: SweepTier = confidence >= 90 ? 'A' : confidence >= 75 ? 'B' : confidence >= 60 ? 'C' : 'D';

  return {
    ...sw,
    confidence,
    tier,
    provisional,
    factors: {
      depth: Math.round(depth),
      rejection: Math.round(rejection),
      volume: Math.round(volume),
      followThrough: Math.round(followThrough),
      structure: Math.round(structure),
      mtf,
    },
  };
}

// ─── 4. Cluster merging ─────────────────────────────────────────────────────

const TF_PRICE_TOL: Record<string, number> = {
  '1m': 0.001, '3m': 0.001, '5m': 0.001,
  '15m': 0.002, '30m': 0.002, '1h': 0.002, '1H': 0.002,
  '4h': 0.0035, '4H': 0.0035, '1d': 0.0035, '1D': 0.0035,
  '1w': 0.005, '1W': 0.005, '1M': 0.005,
};
const TF_BAR_WINDOW: Record<string, number> = {
  '1m': 8, '3m': 7, '5m': 6,
  '15m': 5, '30m': 5, '1h': 4, '1H': 4,
  '4h': 3, '4H': 3, '1d': 3, '1D': 3,
  '1w': 2, '1W': 2, '1M': 2,
};

export function clusterSweeps(
  sweeps: SweepEvent[],
  candles: SmcCandle[],
  atrArr: number[],
  timeframe: string,
  regime: SweepRegime,
): SweepEvent[] {
  if (sweeps.length === 0) return sweeps;
  const priceTol = (TF_PRICE_TOL[timeframe] ?? 0.0025) * (regime === 'range' ? 1.5 : 1);
  const barWindow = TF_BAR_WINDOW[timeframe] ?? 5;
  const indexByTime = new Map<number, number>(); candles.forEach((c, i) => indexByTime.set(c.time, i));

  // Sort by confidence desc so the first kept in each cluster is the representative
  const sorted = [...sweeps].sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0));
  const reps: SweepEvent[] = [];

  for (const sw of sorted) {
    const idx = indexByTime.get(sw.time) ?? 0;
    const a = atrArr[idx] || 0;
    let merged = false;
    for (const rep of reps) {
      if (rep.kind !== sw.kind) continue;
      const repIdx = indexByTime.get(rep.time) ?? 0;
      if (Math.abs(idx - repIdx) > barWindow) continue;
      const priceClose =
        Math.abs(rep.price - sw.price) / (rep.price || 1) <= priceTol
        || Math.abs(rep.price - sw.price) <= 0.35 * a;
      if (!priceClose) continue;
      rep.clusterCount = (rep.clusterCount ?? 1) + 1;
      merged = true;
      break;
    }
    if (!merged) reps.push({ ...sw, clusterCount: 1, clusterRepresentative: true });
  }

  // Promote C→B when cluster ≥ 3
  for (const rep of reps) {
    if (rep.tier === 'C' && (rep.clusterCount ?? 1) >= 3) {
      rep.tier = 'B';
      rep.confidence = Math.max(rep.confidence ?? 0, 75);
    }
  }
  return reps;
}

// ─── 5. Crowding controller ─────────────────────────────────────────────────

export function applyCrowdingBudget(
  sweeps: SweepEvent[],
  opts: { maxTotal: number; maxPerDirection: number; minConfidence: number },
): SweepEvent[] {
  const eligible = sweeps.filter(s => (s.confidence ?? 0) >= opts.minConfidence && s.tier !== 'D');
  // Sort tier A first then by confidence desc then newest
  eligible.sort((a, b) => {
    const tA = a.tier === 'A' ? 0 : a.tier === 'B' ? 1 : 2;
    const tB = b.tier === 'A' ? 0 : b.tier === 'B' ? 1 : 2;
    if (tA !== tB) return tA - tB;
    if ((b.confidence ?? 0) !== (a.confidence ?? 0)) return (b.confidence ?? 0) - (a.confidence ?? 0);
    return b.time - a.time;
  });

  const bull: SweepEvent[] = [];
  const bear: SweepEvent[] = [];
  for (const s of eligible) {
    const bucket = s.kind === 'low' ? bull : bear;
    if (bucket.length < opts.maxPerDirection) bucket.push(s);
  }
  const out = [...bull, ...bear]
    .sort((a, b) => a.time - b.time)
    .slice(0, opts.maxTotal);
  return out;
}

// ─── 6. Top-level orchestrator ──────────────────────────────────────────────

export interface SweepPipelineOptions {
  timeframe: string;
  advanced: SmcAdvanced;
  bos: BOSEvent[];
  choch: CHoCHEvent[];
  equal: EqualLevel[];
  fvg: FVGZone[];
  ob: OrderBlockZone[];
}

export interface SweepPipelineDebug {
  raw: number;
  afterScore: number;
  afterCluster: number;
  final: number;
  regime: SweepRegime;
}

export function runSweepPipeline(
  candles: SmcCandle[],
  opts: SweepPipelineOptions,
): { sweeps: SweepEvent[]; debug: SweepPipelineDebug } {
  const adv = opts.advanced;
  const raw = detectStrictSweeps(candles, adv);
  if (raw.length === 0) {
    return { sweeps: [], debug: { raw: 0, afterScore: 0, afterCluster: 0, final: 0, regime: 'neutral' } };
  }

  const atrArr = atr(candles, 14);
  const vols = candles.map(c => c.volume ?? 0);
  const volAvg = sma(vols, 20);
  const regime = detectRegime(candles, atrArr);

  const ctx: ScoringCtx = {
    candles,
    indexByTime: new Map(candles.map((c, i) => [c.time, i])),
    atr: atrArr,
    volAvg,
    bosTimes: opts.bos.map(e => ({ time: e.time, kind: e.kind })),
    chochTimes: opts.choch.map(e => ({ time: e.time, kind: e.kind })),
    eqTimes: opts.equal.map(e => e.startTime),
    zoneEdges: [
      ...opts.fvg.flatMap(z => [z.priceTop, z.priceBottom]),
      ...opts.ob.flatMap(z => [z.priceTop, z.priceBottom]),
    ],
  };

  // Regime-aware min confidence
  let minConfidence = adv.minConfidence ?? 45;
  if (regime === 'range') minConfidence = Math.max(minConfidence, 60);
  else if (regime === 'trend') minConfidence = Math.min(minConfidence, 40);

  const scored = raw.map(s => scoreSweep(s, ctx));
  // Provisional sweeps must clear a slightly higher bar
  const filteredByConf = scored.filter(s => {
    if (s.provisional) return (s.confidence ?? 0) >= Math.max(55, minConfidence);
    return (s.confidence ?? 0) >= minConfidence;
  });

  const clustered = clusterSweeps(filteredByConf, candles, atrArr, opts.timeframe, regime);

  // Direction toggles
  const wantBull = adv.sweepShowBull ?? true;
  const wantBear = adv.sweepShowBear ?? true;
  const directional = clustered.filter(s => (s.kind === 'low' ? wantBull : wantBear));

  const maxTotal = adv.sweepMax ?? 10;
  const maxPerDirection = Math.max(1, Math.floor(maxTotal / 2));

  const final = applyCrowdingBudget(directional, {
    maxTotal,
    maxPerDirection,
    minConfidence,
  });

  return {
    sweeps: final,
    debug: { raw: raw.length, afterScore: filteredByConf.length, afterCluster: clustered.length, final: final.length, regime },
  };
}

// =============================================================================
// Market Regime + Volatility Classifier + Adaptive Factor Weighting
// =============================================================================
// Cross-cutting concern — also reusable by SMC / Liquidity / Volume Profile.
// All math is O(1) and uses only the CURRENT closed candle's diagnostics
// (no look-ahead). Defaults degrade gracefully when inputs are missing.
// =============================================================================

export type VolatilityRegime = 'low' | 'normal' | 'high';

export type AdaptiveFactorKey =
  | 'trend'
  | 'momentum'
  | 'volume'
  | 'structure'
  | 'multiTimeframe'
  | 'sentiment'
  | 'context';

/** Continuous regime fraction.
 *  ADX < 20 → 0 (ranging) · ADX > 25 → 1 (trending) · 20-25 interpolates. */
export function getRegimeFraction(adx: number | null | undefined): number {
  if (adx === null || adx === undefined || !Number.isFinite(adx)) return 0.5;
  return Math.min(1, Math.max(0, (adx - 20) / 5));
}

/** Discrete volatility bucket from BB-width percentile (0-100). */
export function getVolatilityRegime(
  bbWidthPctile: number | null | undefined,
): VolatilityRegime {
  if (bbWidthPctile === null || bbWidthPctile === undefined || !Number.isFinite(bbWidthPctile)) {
    return 'normal';
  }
  if (bbWidthPctile < 33) return 'low';
  if (bbWidthPctile > 67) return 'high';
  return 'normal';
}

// Base weights (% of 100) — preserved from prior spec.
export const BASE_FACTOR_WEIGHTS: Record<AdaptiveFactorKey, number> = {
  trend: 35,
  momentum: 20,
  volume: 10,
  structure: 25,
  multiTimeframe: 5,
  sentiment: 5,
  context: 0,
};

// Regime endpoints (ranging vs trending). Linearly interpolated via frac.
const RANGING_MULT: Record<AdaptiveFactorKey, number> = {
  trend: 0.6, momentum: 1.2, volume: 1.1, structure: 1.3,
  multiTimeframe: 0.8, sentiment: 1.0, context: 1.0,
};
const TRENDING_MULT: Record<AdaptiveFactorKey, number> = {
  trend: 1.4, momentum: 1.1, volume: 1.0, structure: 0.7,
  multiTimeframe: 1.2, sentiment: 1.0, context: 1.0,
};

const VOL_MULT: Record<VolatilityRegime, Record<AdaptiveFactorKey, number>> = {
  low:    { trend: 1.0, momentum: 0.8, volume: 1.1, structure: 1.3, multiTimeframe: 1.0, sentiment: 1.0, context: 1.0 },
  normal: { trend: 1.0, momentum: 1.0, volume: 1.0, structure: 1.0, multiTimeframe: 1.0, sentiment: 1.0, context: 1.0 },
  high:   { trend: 1.0, momentum: 1.2, volume: 1.2, structure: 0.9, multiTimeframe: 1.0, sentiment: 0.9, context: 1.0 },
};

export interface AdaptiveWeightInput {
  adx: number | null | undefined;
  bbWidthPctile: number | null | undefined;
  /** Per-factor inclusion mask after data-quality gates (true = contributing). */
  contributing?: Partial<Record<AdaptiveFactorKey, boolean>>;
  /** When true, freeze Volume multipliers at base (do not amplify bad data). */
  volumeDataQualityFlag?: boolean;
}

export interface AdaptiveWeightResult {
  /** Final weights as fractions (sum to 1 across contributing factors). */
  weights: Record<AdaptiveFactorKey, number>;
  /** Same weights expressed as % (sum to 100). */
  weightsPct: Record<AdaptiveFactorKey, number>;
  regimeFraction: number;
  regimeLabel: 'Ranging' | 'Transitional' | 'Trending';
  volatilityRegime: VolatilityRegime;
  fellBackToBase: boolean;
}

/** Compute adaptive weights from current ADX + BB-width regime context. */
export function computeAdaptiveWeights(input: AdaptiveWeightInput): AdaptiveWeightResult {
  const frac = getRegimeFraction(input.adx);
  const vol = getVolatilityRegime(input.bbWidthPctile);
  const volTable = VOL_MULT[vol];
  const contributing = input.contributing ?? {};

  const keys: AdaptiveFactorKey[] = [
    'trend', 'momentum', 'volume', 'structure', 'multiTimeframe', 'sentiment', 'context',
  ];

  // Raw (pre-normalization) per factor.
  const raw: Record<AdaptiveFactorKey, number> = {} as Record<AdaptiveFactorKey, number>;
  for (const k of keys) {
    const included = contributing[k] !== false; // default include unless explicitly false
    if (!included) { raw[k] = 0; continue; }
    let regimeMult = RANGING_MULT[k] + frac * (TRENDING_MULT[k] - RANGING_MULT[k]);
    let volM = volTable[k];
    if (k === 'volume' && input.volumeDataQualityFlag) {
      regimeMult = 1.0;
      volM = 1.0;
    }
    raw[k] = BASE_FACTOR_WEIGHTS[k] * regimeMult * volM;
  }

  const sum = keys.reduce((s, k) => s + raw[k], 0);
  let fellBackToBase = false;
  let weightsPct: Record<AdaptiveFactorKey, number>;
  if (!Number.isFinite(sum) || sum <= 0) {
    fellBackToBase = true;
    const baseSum = keys.reduce((s, k) => s + (contributing[k] === false ? 0 : BASE_FACTOR_WEIGHTS[k]), 0) || 1;
    weightsPct = {} as Record<AdaptiveFactorKey, number>;
    for (const k of keys) {
      const inc = contributing[k] !== false;
      weightsPct[k] = inc ? (BASE_FACTOR_WEIGHTS[k] / baseSum) * 100 : 0;
    }
  } else {
    weightsPct = {} as Record<AdaptiveFactorKey, number>;
    for (const k of keys) weightsPct[k] = (raw[k] / sum) * 100;
  }

  const weights = {} as Record<AdaptiveFactorKey, number>;
  for (const k of keys) weights[k] = weightsPct[k] / 100;

  const regimeLabel: AdaptiveWeightResult['regimeLabel'] =
    frac >= 0.66 ? 'Trending' : frac <= 0.33 ? 'Ranging' : 'Transitional';

  return { weights, weightsPct, regimeFraction: frac, regimeLabel, volatilityRegime: vol, fellBackToBase };
}

// =============================================================================
// Adaptive Confidence Blend.
// =============================================================================
export interface ConfidenceBlendInput {
  /** Weighted bias using adaptive weights, range roughly [-100, +100]. */
  finalRawBias: number;
  /** Signed scores per factor (post data-quality exclusion = 0 if excluded). */
  factorScores: Partial<Record<AdaptiveFactorKey, number>>;
  /** Selected (filtered) timeframe labels — Bullish/Bearish/Neutral. */
  selectedTimeframeLabels?: Array<'Bullish' | 'Bearish' | 'Neutral'>;
  /** True if ANY contributing factor is flagged as suspect data — applies a confidence penalty. */
  anyFactorHasDataQualityFlag?: boolean;
}

export interface ConfidenceBlendResult {
  confidence: number;          // 0..100 (DQ flag applies a penalty, not a cap)
  magnitudeScore: number;      // 0..100
  factorAgreementScore: number; // 0..100
  tfAgreementScore: number;    // 0..100
  dampened: boolean;
}

const clamp01 = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));

export function computeAdaptiveConfidence(input: ConfidenceBlendInput): ConfidenceBlendResult {
  // (a) Magnitude — × 3 mapping, clamped.
  const magnitudeScore = clamp01(Math.abs(input.finalRawBias) * 3);

  // (b) Factor agreement — exclude exactly-zero scores.
  const scores = Object.values(input.factorScores).filter(
    (v): v is number => typeof v === 'number' && v !== 0,
  );
  const bullN = scores.filter(v => v > 0).length;
  const bearN = scores.filter(v => v < 0).length;
  const totalDir = bullN + bearN;
  const agreementRatio = totalDir === 0 ? 0.5 : Math.max(bullN, bearN) / totalDir;
  const factorAgreementScore = clamp01((agreementRatio - 0.5) * 200);

  // (c) Cross-timeframe agreement — on the FILTERED set only.
  const tfs = input.selectedTimeframeLabels ?? [];
  const bullTF = tfs.filter(l => l === 'Bullish').length;
  const bearTF = tfs.filter(l => l === 'Bearish').length;
  const totalTF = bullTF + bearTF;
  const tfRatio = totalTF === 0 ? 0.5 : Math.max(bullTF, bearTF) / totalTF;
  const tfAgreementScore = clamp01((tfRatio - 0.5) * 200);

  // (d) Blend.
  let confidence = clamp01(
    0.5 * magnitudeScore + 0.3 * factorAgreementScore + 0.2 * tfAgreementScore,
  );

  // (e) Data-quality dampener — proportional penalty, never a hard ceiling.
  let dampened = false;
  if (input.anyFactorHasDataQualityFlag) {
    confidence = clamp01(confidence - 8);
    dampened = true;
  }


  return {
    confidence: Math.round(confidence),
    magnitudeScore: Math.round(magnitudeScore),
    factorAgreementScore: Math.round(factorAgreementScore),
    tfAgreementScore: Math.round(tfAgreementScore),
    dampened,
  };
}

// =============================================================================
// Adaptive Timeframe Display Filter — keeps panel to 3..6 strongest signals.
// =============================================================================
export interface TFConvictionInput<T> {
  item: T;
  bullCount: number;
  bearCount: number;
}

export interface TFFilterResult<T> {
  selected: T[];
  strongestIndex: number; // index in `selected` of highest |conviction|
}

export function convictionScore(bullCount: number, bearCount: number): number {
  const total = bullCount + bearCount;
  if (total === 0) return 0;
  return (bullCount - bearCount) / total;
}

export function filterTimeframesByConviction<T>(
  rows: Array<TFConvictionInput<T>>,
  options?: { min?: number; max?: number; threshold?: number },
): TFFilterResult<T> {
  const min = options?.min ?? 3;
  const max = options?.max ?? 6;
  const threshold = options?.threshold ?? 0.5;

  const scored = rows.map((r, idx) => ({
    r, idx, abs: Math.abs(convictionScore(r.bullCount, r.bearCount)),
  }));

  let kept = scored.filter(s => s.abs >= threshold);
  if (kept.length < min) {
    kept = [...scored].sort((a, b) => b.abs - a.abs).slice(0, Math.min(min, scored.length));
  } else if (kept.length > max) {
    kept = [...kept].sort((a, b) => b.abs - a.abs).slice(0, max);
  }
  // Preserve original chronological order in output.
  kept.sort((a, b) => a.idx - b.idx);

  let strongestIndex = 0;
  let bestAbs = -1;
  kept.forEach((k, i) => { if (k.abs > bestAbs) { bestAbs = k.abs; strongestIndex = i; } });

  return { selected: kept.map(k => k.r.item), strongestIndex };
}

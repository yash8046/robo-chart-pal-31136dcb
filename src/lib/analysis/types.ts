// Shared types for the deterministic AI analysis engine.
// All sub-factor scores are normalized to [-100, +100].
// Confidence is always 0..100 (and hard-capped at 95).

export type Bias = 'BULLISH' | 'BEARISH' | 'NEUTRAL';
/** Confidence band (spec v5) — 5 tiers mapped to practical trading conviction:
 *  0-30 Weak · 30-50 Moderate · 50-70 Strong · 70-85 High Conviction · 85-100 Exceptional. */
export type ConfidenceLevel = 'Weak' | 'Moderate' | 'Strong' | 'High Conviction' | 'Exceptional';
/** Direction label — independent of confidence (spec v4). */
export type DirectionLabel =
  | 'Strong Bullish' | 'Bullish' | 'Slightly Bullish'
  | 'Neutral'
  | 'Slightly Bearish' | 'Bearish' | 'Strong Bearish';
export type RiskLevel = 'Low' | 'Medium' | 'High';
export type MarketStatus =
  | 'open'
  | 'closed'
  | 'pre_market'
  | 'post_market'
  | 'weekend'
  | 'holiday'
  | 'crypto_24x7';

export interface FactorScores {
  trend: number;            // SMA/EMA stack — correlation-collapsed
  momentum: number;         // RSI + MACD + ROC composite
  volume: number;           // RVOL + OBV + flow
  structure: number;        // HH/HL/LH/LL + S/R
  multiTimeframe: number;   // alignment across TFs (diminishing returns)
  sentiment: number;        // news + social (capped contribution)
  context: number;          // index / BTC dominance
  /** Derived back-compat field = 0.6*trend + 0.4*momentum. */
  technical: number;
}

export interface FactorWeights {
  trend: number;
  momentum: number;
  volume: number;
  structure: number;
  multiTimeframe: number;
  sentiment: number;
  context: number;
  /** Kept for back-compat in legacy consumers; not used in scoring. */
  technical: number;
}

// Asset-class-specific weight tables (spec v5). Trend + Structure dominate.
// Each table sums to 1.0 (context is now 0; directionalTrend is layered in parallel
// at a small ~5% weight inside the engine).
export const IN_EQUITY_WEIGHTS: FactorWeights = {
  trend: 0.35, structure: 0.25, momentum: 0.20, volume: 0.10,
  multiTimeframe: 0.05, sentiment: 0.05, context: 0, technical: 0,
};
export const US_EQUITY_WEIGHTS: FactorWeights = {
  trend: 0.35, structure: 0.20, momentum: 0.20, volume: 0.12,
  multiTimeframe: 0.05, sentiment: 0.05, context: 0.03, technical: 0,
};
export const CRYPTO_WEIGHTS: FactorWeights = {
  trend: 0.35, structure: 0.20, momentum: 0.25, volume: 0.10,
  multiTimeframe: 0.05, sentiment: 0.03, context: 0.02, technical: 0,
};
/** Directional Trend-Strength (DMI) weight applied in parallel per asset class.
 *  v5: lowered so the headline weights stay close to the spec. */
export const DIRECTIONAL_WEIGHTS = { IN: 0.05, US: 0.05, CRYPTO: 0.05 } as const;

export function selectWeights(assetType: 'stock' | 'crypto', region: 'IN' | 'US'): FactorWeights {
  if (assetType === 'crypto') return CRYPTO_WEIGHTS;
  return region === 'US' ? US_EQUITY_WEIGHTS : IN_EQUITY_WEIGHTS;
}

export const DEFAULT_WEIGHTS: FactorWeights = IN_EQUITY_WEIGHTS;

// Multi-timeframe weights as per spec (1m=1 ... 1M=20)
export const TIMEFRAME_WEIGHTS: Record<string, number> = {
  '1m': 1, '3m': 1, '5m': 2,
  '15m': 3, '30m': 4,
  '1h': 5, '60m': 5,
  '4h': 7,
  '1d': 10, 'D': 10,
  '1w': 15, 'W': 15,
  '1M': 20, 'M': 20,
};

export interface EngineDiagnostics {
  trend: number;
  momentum: number;
  volatilityRegime: 'low' | 'normal' | 'high' | 'extreme';
  bbWidthPctile: number;
  rvol: number;
  obvSlope: number;
  swingStructure: 'uptrend' | 'downtrend' | 'range' | 'transition';
  mtfAlignment: number;
  marketContextBias: number;
  adx: number;
  /** NEW (v3): DMI directional components — direction comes from sign(+DI − −DI). */
  plusDI: number;
  minusDI: number;
  dmiGap: number;            // 0..100 (gap as % of (+DI + -DI))
  directionalTrend: number;  // signed -100..+100 = dir × gap × adxMultiplier
  /** NEW (v3): single-source regime label, derived ONLY from trend score. */
  regime: 'trending up' | 'trending down' | 'ranging';
  penalties: Array<{ name: string; points: number }>;
  alignedTimeframes: number;
}

export interface ClassifiedFactor {
  name: string;
  detail: string;
  score: number | null;
  bucket: 'bullish' | 'bearish' | 'neutral';
}

export interface ClassifiedFactors {
  bullish: ClassifiedFactor[];
  bearish: ClassifiedFactor[];
  neutral: ClassifiedFactor[];
}

/**
 * The two headline "Key Factors" surfaced in the AI Analysis UI.
 *   • market    — external market / macro / news / sentiment driver (never an indicator)
 *   • technical — indicator or price-action driver
 * Either may be null when no genuine factor exists (never fabricated).
 */
export interface KeyFactorPair {
  market: ClassifiedFactor | null;
  technical: ClassifiedFactor | null;
}

export interface DataQualityGate {
  name: string;
  triggered: boolean;
  action: 'exclude' | 'halve' | 'annotate' | 'none';
  excludes?: Array<keyof FactorScores>;
}

export interface DataQuality {
  volumeReliable: boolean;
  warnings: string[];
  /** NEW (v3): explicit gate audit log. */
  gates: DataQualityGate[];
}

export interface InvalidationBlock {
  price: { level: number; side: 'above' | 'below'; text: string } | null;
  indicator: { name: string; condition: string } | null;
  disclaimer: string;
}

export interface MtfRow {
  timeframe: string;
  rawBias: number;
  label: string;
  aligned: number;
  total: number;
  stale: boolean;
}

export interface AnalysisOutput {
  marketStatus: MarketStatus;
  factorScores: FactorScores;
  weights: FactorWeights;
  /** NEW (v3): per-factor inclusion mask after data-quality gates. */
  factorContributing: Record<keyof FactorScores, boolean>;
  /** NEW (v3): weights after exclusion re-normalization (sums to 1). */
  weightsNormalized: FactorWeights;
  rawBias: number;
  finalConfidence: number;
  bias: Bias;
  /** NEW (v4): Direction label derived ONLY from rawBias — never from confidence. */
  directionLabel: DirectionLabel;
  confidenceLevel: ConfidenceLevel;
  /** NEW (v4): Suggested trading stance string ("Trend Following", "Wait for confirmation", "Range / No-Trade"). */
  tradingStance: string;
  riskLevel: RiskLevel;
  diagnostics: EngineDiagnostics;
  classified: ClassifiedFactors;
  /** Exactly one market factor + one technical factor (either may be null). */
  keyFactors: KeyFactorPair;
  dataQuality: DataQuality;
  /** NEW (v3): observational invalidation block. */
  invalidation: InvalidationBlock;
  /** NEW (v3): canonical MTF rows (label uses same threshold fn as headline). */
  mtfTable: MtfRow[];
  deterministicCommentary: string;
  inputsHash: string;
  generatedAt: number;
  keyDrivers: string[];
  riskFactors: string[];
  commentary: string;
}



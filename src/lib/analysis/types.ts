// Shared types for the deterministic AI analysis engine.
// All sub-factor scores are normalized to [-100, +100].
// Confidence is always 0..100 (and hard-capped at 95).

export type Bias = 'BULLISH' | 'BEARISH' | 'NEUTRAL';
export type ConfidenceLevel = 'Low' | 'Moderate' | 'High' | 'Very High';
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

// Rebalanced weights — sentiment can no longer dominate.
export const DEFAULT_WEIGHTS: FactorWeights = {
  trend:          0.30,
  momentum:       0.20,
  volume:         0.15,
  structure:      0.15,
  multiTimeframe: 0.10,
  sentiment:      0.05,
  context:        0.05,
  technical:      0,
};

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
  trend: number;            // -100..+100
  momentum: number;
  volatilityRegime: 'low' | 'normal' | 'high' | 'extreme';
  bbWidthPctile: number;    // 0..100
  rvol: number;             // relative volume multiplier
  obvSlope: number;         // normalized slope
  swingStructure: 'uptrend' | 'downtrend' | 'range' | 'transition';
  mtfAlignment: number;     // -100..+100 weighted by TIMEFRAME_WEIGHTS
  marketContextBias: number;// -100..+100
  adx: number;              // raw ADX (0..100)
  /** Penalties applied to confidence — itemized for explainability. */
  penalties: Array<{ name: string; points: number }>;
  alignedTimeframes: number;
}

export interface ClassifiedFactor {
  /** Short label, e.g. "Trend", "RSI", "ADX". */
  name: string;
  /** Full description: e.g. "RSI 41 — mild bearish momentum, above oversold". */
  detail: string;
  /** Signed score that drove the classification, or null when not numeric (e.g. ADX strength). */
  score: number | null;
  /** Where this factor belongs. */
  bucket: 'bullish' | 'bearish' | 'neutral';
}

export interface ClassifiedFactors {
  bullish: ClassifiedFactor[];
  bearish: ClassifiedFactor[];
  neutral: ClassifiedFactor[];
}

export interface DataQuality {
  /** True when volume data passes sanity checks (non-zero on liquid assets, etc). */
  volumeReliable: boolean;
  /** Free-form warnings shown to the user. */
  warnings: string[];
}

export interface AnalysisOutput {
  marketStatus: MarketStatus;
  factorScores: FactorScores;
  weights: FactorWeights;
  rawBias: number;          // weighted sum, -100..+100
  finalConfidence: number;  // 0..95, calibrated + compressed + capped
  bias: Bias;
  confidenceLevel: ConfidenceLevel;
  riskLevel: RiskLevel;
  diagnostics: EngineDiagnostics;
  /** Deterministic factor classification — authoritative for UI lists. */
  classified: ClassifiedFactors;
  /** Data-quality flags (volume sanity, etc). */
  dataQuality: DataQuality;
  /** Deterministic prose summary derived from scores — used as fallback when LLM contradicts. */
  deterministicCommentary: string;
  inputsHash: string;
  generatedAt: number;
  // Filled by AI explanation layer (text-only). Never numeric.
  keyDrivers: string[];
  riskFactors: string[];
  commentary: string;
}


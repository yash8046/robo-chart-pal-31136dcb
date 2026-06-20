// Shared types for the Smart Money Concepts module.
// Detector outputs are observational only — no buy/sell semantics.

export type SmcStrength = 'low' | 'med' | 'high';

export interface SwingPoint {
  index: number;
  time: number;
  price: number;
  kind: 'high' | 'low';
}

export interface BOSEvent {
  id: string;
  kind: 'bull' | 'bear';
  time: number;            // break candle time
  price: number;           // broken swing level
  strength: SmcStrength;
}

export interface CHoCHEvent {
  id: string;
  kind: 'bull' | 'bear';   // new direction after the shift
  time: number;
  price: number;
  strength: SmcStrength;
}

export interface FVGZone {
  id: string;
  kind: 'bull' | 'bear';
  startTime: number;       // earliest candle (i-2)
  endTime: number;         // extends right until mitigated or last candle
  priceTop: number;
  priceBottom: number;
  mitigated: boolean;
}

export interface SweepEvent {
  id: string;
  kind: 'high' | 'low';    // swept a prior swing high (bear sweep) or low (bull sweep)
  time: number;
  price: number;           // wick extreme
}

export interface EqualLevel {
  id: string;
  kind: 'eqh' | 'eql';
  price: number;
  startTime: number;
  endTime: number;
}

export interface OrderBlockZone {
  id: string;
  kind: 'bull' | 'bear';
  startTime: number;
  endTime: number;
  priceTop: number;
  priceBottom: number;
  mitigated: boolean;
}

export type SmcPresetId = 'beginner' | 'balanced' | 'advanced' | 'scalping' | 'swing';

export interface SmcToggles {
  bos: boolean;
  choch: boolean;
  fvg: boolean;
  sweep: boolean;
  equalHL: boolean;
  obBull: boolean;
  obBear: boolean;
}

export interface SmcAdvanced {
  bosSensitivity: 'low' | 'med' | 'high'; // → swing lookback 5/3/2
  fvgMinSizePct: number;                  // default 0.05
  maxZones: number;                       // default 12
  autoCleanOldSignals: boolean;
  mtfConfirm: boolean;
  showLabels: boolean;
  compactMode: boolean;
}

export interface SmcSettings {
  enabled: boolean;
  mode: 'preset' | 'custom';
  preset: SmcPresetId | null;
  toggles: SmcToggles;
  advanced: SmcAdvanced;
  onboardingSeenAt: number | null;
}

export interface SmcResult {
  bos: BOSEvent[];
  choch: CHoCHEvent[];
  fvg: FVGZone[];
  sweep: SweepEvent[];
  equal: EqualLevel[];
  ob: OrderBlockZone[];
  computedAt: number;
  ms: number;
}

export interface SmcCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

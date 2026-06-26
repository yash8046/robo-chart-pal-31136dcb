// Shared types for the Smart Money Concepts module.
// Detector outputs are observational only — no buy/sell semantics.

export type SmcStrength = 'low' | 'med' | 'high';
export type SmcSize = 'S' | 'M' | 'L';
export type SmcConfirmation = 'wick' | 'close' | 'both';
export type SmcDirectionFilter = 'bull' | 'bear' | 'both';
export type SmcMtfMode = 'disabled' | 'optional' | 'required';
export type SmcPerfMode = 'auto' | 'quality' | 'battery';
export type SmcOverlayTransparency = 'low' | 'medium' | 'high';
export type SmcZoneWidth = 'narrow' | 'medium' | 'wide';
export type SmcAlertMethod = 'push' | 'inapp' | 'both';

export interface SwingPoint {
  index: number;
  time: number;
  price: number;
  kind: 'high' | 'low';
}

export interface BOSEvent {
  id: string;
  kind: 'bull' | 'bear';
  time: number;
  price: number;
  strength: SmcStrength;
}

export interface CHoCHEvent {
  id: string;
  kind: 'bull' | 'bear';
  time: number;
  price: number;
  strength: SmcStrength;
}

export interface FVGZone {
  id: string;
  kind: 'bull' | 'bear';
  startTime: number;
  endTime: number;
  priceTop: number;
  priceBottom: number;
  mitigated: boolean;
  /** 'none' | 'partial' | 'full' — only populated when fvgFillTracking is on */
  filled?: 'none' | 'partial' | 'full';
  /** 0..1 — fraction of zone height that has been filled */
  fillPct?: number;
}

export type SweepTier = 'A' | 'B' | 'C' | 'D';

export interface SweepEvent {
  id: string;
  kind: 'high' | 'low';
  time: number;
  price: number;
  // pipeline-enriched (optional)
  confidence?: number;
  tier?: SweepTier;
  factors?: {
    depth: number; rejection: number; volume: number;
    followThrough: number; structure: number; mtf: number;
  };
  clusterCount?: number;
  clusterRepresentative?: boolean;
  provisional?: boolean;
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
  /** true once the OB has been violated and flipped into a breaker block.
   *  When breaker=true, `kind` reflects the *new* polarity (inverse of original). */
  breaker?: boolean;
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

// All advanced fields. New optional fields are additive — detector ignores them today
// and adopts them progressively. Defaults are merged in smcStorage.
export interface SmcAdvanced {
  // ── Core (already in use by detector) ──
  bosSensitivity: 'low' | 'med' | 'high';
  fvgMinSizePct: number;
  maxZones: number;
  autoCleanOldSignals: boolean;
  mtfConfirm: boolean;
  showLabels: boolean;
  compactMode: boolean;

  // ── Structure (BOS) ──
  bosConfirmation?: SmcConfirmation;
  bosShowLabels?: boolean;
  bosLabelSize?: SmcSize;
  bosMax?: number;

  // ── Structure (CHoCH) ──
  chochSensitivity?: 'low' | 'med' | 'high';
  chochConfirmation?: SmcConfirmation;
  chochShowLabels?: boolean;
  chochLabelSize?: SmcSize;
  chochMax?: number;

  // ── Liquidity (Sweeps) ──
  sweepSensitivity?: 'low' | 'med' | 'high';
  sweepMinSizePct?: number;
  sweepRejection?: boolean;
  sweepVolume?: boolean;
  sweepMultiCandle?: boolean;
  sweepShowBull?: boolean;
  sweepShowBear?: boolean;
  sweepMax?: number;

  // ── Equal Highs / Lows ──
  eqhEnabled?: boolean;
  eqhMinDistPct?: number;
  eqhStrength?: 'low' | 'med' | 'high';
  eqlEnabled?: boolean;
  eqlMinDistPct?: number;
  eqlStrength?: 'low' | 'med' | 'high';

  // ── FVG ──
  fvgSensitivity?: 'low' | 'med' | 'high';
  fvgFillTracking?: boolean;
  fvgAutoHideFilled?: boolean;
  fvgShowBull?: boolean;
  fvgShowBear?: boolean;
  fvgMax?: number;

  // ── Order Blocks ──
  obEnabled?: boolean;
  obShowBull?: boolean;
  obShowBear?: boolean;
  obMinStrength?: 'low' | 'med' | 'high';
  obVolume?: boolean;
  obRetest?: boolean;
  obAutoRemoveBroken?: boolean;
  obMax?: number;

  // ── Visuals ──
  visualShowLabels?: boolean;
  visualLabelSize?: SmcSize;
  visualLabelOpacity?: number;     // 30..100
  visualCompactLabels?: boolean;
  visualShowTooltips?: boolean;
  overlayTransparency?: SmcOverlayTransparency;
  zoneWidth?: SmcZoneWidth;
  colors?: Partial<Record<
    | 'bosBull' | 'bosBear' | 'chochBull' | 'chochBear'
    | 'sweepBull' | 'sweepBear' | 'fvgBull' | 'fvgBear'
    | 'obBull' | 'obBear', string
  >>;

  // ── Filters ──
  minConfidence?: number;          // 0..100
  ignoreWeak?: boolean;
  onlyHighProb?: boolean;
  mtf?: SmcMtfMode;
  htfBiasFilter?: boolean;

  // ── Mobile Performance ──
  perfMode?: SmcPerfMode;
  maxSignals?: number;             // 10..80
  autoCleanOld?: boolean;
  reduceDensity?: boolean;
  simplifiedRendering?: boolean;
  batterySaver?: boolean;

  // ── Learning ──
  learnBeginnerExplanations?: boolean;
  learnTooltips?: boolean;
  learnWhySignal?: boolean;
  learnAutoCards?: boolean;

  // ── Alerts ──
  alerts?: {
    bos: { enabled: boolean; direction: SmcDirectionFilter };
    choch: { enabled: boolean; direction: SmcDirectionFilter };
    sweep: { enabled: boolean; direction: SmcDirectionFilter };
    fvg: { enabled: boolean; direction: SmcDirectionFilter };
    ob: { enabled: boolean; direction: SmcDirectionFilter };
    method: SmcAlertMethod;
    cooldownSec: number;
  };

  // ── UI tier disclosure ──
  showAdvanced?: boolean;
  expertUnlocked?: boolean;
}

export interface SmcSettings {
  enabled: boolean;
  mode: 'preset' | 'custom';
  preset: SmcPresetId | null;
  toggles: SmcToggles;
  advanced: SmcAdvanced;
  onboardingSeenAt: number | null;
  activeProfileId?: string | null;
}

export interface SmcProfile {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  scope: 'global' | string;       // 'global' or `${symbol}:${tf}`
  basePreset: SmcPresetId | null;
  toggles: SmcToggles;
  advanced: SmcAdvanced;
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

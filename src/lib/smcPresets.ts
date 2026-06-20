import type { SmcAdvanced, SmcPresetId, SmcToggles } from './smcTypes';

export interface SmcPresetDef {
  id: SmcPresetId;
  label: string;
  subtitle: string;
  bestFor: string;
  description: string;
  experienceLevel: 'New' | 'Intermediate' | 'Experienced';
  recommendedTimeframes: string[];
  signalsIncluded: string[];
  recommended?: boolean;
  toggles: SmcToggles;
  advanced: SmcAdvanced;
}

// Comprehensive default — every optional advanced field set so the UI is fully wired.
const baseAdvanced: SmcAdvanced = {
  // core
  bosSensitivity: 'med',
  fvgMinSizePct: 0.05,
  maxZones: 12,
  autoCleanOldSignals: true,
  mtfConfirm: false,
  showLabels: true,
  compactMode: false,

  // BOS
  bosConfirmation: 'close',
  bosShowLabels: true,
  bosLabelSize: 'M',
  bosMax: 10,

  // CHoCH
  chochSensitivity: 'med',
  chochConfirmation: 'close',
  chochShowLabels: true,
  chochLabelSize: 'M',
  chochMax: 8,

  // Sweeps
  sweepSensitivity: 'med',
  sweepMinSizePct: 0.05,
  sweepRejection: true,
  sweepVolume: false,
  sweepMultiCandle: false,
  sweepShowBull: true,
  sweepShowBear: true,
  sweepMax: 10,

  // Equal H/L
  eqhEnabled: false,
  eqhMinDistPct: 0.05,
  eqhStrength: 'med',
  eqlEnabled: false,
  eqlMinDistPct: 0.05,
  eqlStrength: 'med',

  // FVG
  fvgSensitivity: 'med',
  fvgFillTracking: true,
  fvgAutoHideFilled: true,
  fvgShowBull: true,
  fvgShowBear: true,
  fvgMax: 6,

  // OB
  obEnabled: false,
  obShowBull: true,
  obShowBear: true,
  obMinStrength: 'med',
  obVolume: false,
  obRetest: false,
  obAutoRemoveBroken: true,
  obMax: 6,

  // Visuals
  visualShowLabels: true,
  visualLabelSize: 'M',
  visualLabelOpacity: 90,
  visualCompactLabels: false,
  visualShowTooltips: true,
  overlayTransparency: 'medium',
  zoneWidth: 'medium',
  colors: {},

  // Filters
  minConfidence: 40,
  ignoreWeak: true,
  onlyHighProb: false,
  mtf: 'optional',
  htfBiasFilter: false,

  // Performance
  perfMode: 'auto',
  maxSignals: 40,
  autoCleanOld: true,
  reduceDensity: false,
  simplifiedRendering: false,
  batterySaver: false,

  // Learning
  learnBeginnerExplanations: false,
  learnTooltips: true,
  learnWhySignal: true,
  learnAutoCards: false,

  // Alerts
  alerts: {
    bos:   { enabled: false, direction: 'both' },
    choch: { enabled: false, direction: 'both' },
    sweep: { enabled: false, direction: 'both' },
    fvg:   { enabled: false, direction: 'both' },
    ob:    { enabled: false, direction: 'both' },
    method: 'inapp',
    cooldownSec: 30,
    quietHours: { enabled: false, from: '22:00', to: '07:00' },
  },

  showAdvanced: false,
  expertUnlocked: false,
};

const noTog: SmcToggles = {
  bos: false, choch: false, fvg: false, sweep: false,
  equalHL: false, obBull: false, obBear: false,
};

export const SMC_PRESETS: SmcPresetDef[] = [
  {
    id: 'beginner',
    label: 'Beginner',
    subtitle: 'BOS · Trend Shift',
    bestFor: 'Just learning structure',
    description: 'Only the big structure shifts. Clean and easy.',
    experienceLevel: 'New',
    recommendedTimeframes: ['15m', '1h', '4h'],
    signalsIncluded: ['Break of Structure', 'Change of Character'],
    toggles: { ...noTog, bos: true, choch: true },
    advanced: {
      ...baseAdvanced,
      maxZones: 6,
      compactMode: true,
      visualCompactLabels: true,
      learnBeginnerExplanations: true,
      learnAutoCards: true,
      bosMax: 6,
      chochMax: 4,
    },
  },
  {
    id: 'balanced',
    label: 'Balanced',
    subtitle: 'BOS · Trend Shift · Imbalance · Sweep',
    bestFor: 'Best for most traders',
    description: 'Best mix of clarity and signal coverage.',
    experienceLevel: 'Intermediate',
    recommendedTimeframes: ['15m', '1h', '4h', '1D'],
    signalsIncluded: ['BOS', 'CHoCH', 'FVG', 'Liquidity Sweep'],
    recommended: true,
    toggles: { ...noTog, bos: true, choch: true, fvg: true, sweep: true },
    advanced: { ...baseAdvanced },
  },
  {
    id: 'advanced',
    label: 'Advanced',
    subtitle: 'Everything on',
    bestFor: 'Experienced traders',
    description: 'Every concept on. Dense but complete.',
    experienceLevel: 'Experienced',
    recommendedTimeframes: ['Any'],
    signalsIncluded: ['BOS', 'CHoCH', 'FVG', 'Sweep', 'EQH/EQL', 'Order Blocks'],
    toggles: { bos: true, choch: true, fvg: true, sweep: true, equalHL: true, obBull: true, obBear: true },
    advanced: {
      ...baseAdvanced,
      bosSensitivity: 'high',
      chochSensitivity: 'high',
      sweepSensitivity: 'high',
      fvgSensitivity: 'high',
      maxZones: 18,
      bosMax: 15, chochMax: 12, sweepMax: 15, fvgMax: 12, obMax: 10,
      eqhEnabled: true, eqlEnabled: true, obEnabled: true,
      showAdvanced: true,
    },
  },
  {
    id: 'scalping',
    label: 'Scalping',
    subtitle: 'Tight zones · 1m–5m',
    bestFor: '1m / 3m / 5m timeframes',
    description: 'Tight zones, high sensitivity for fast charts.',
    experienceLevel: 'Experienced',
    recommendedTimeframes: ['1m', '3m', '5m'],
    signalsIncluded: ['BOS', 'CHoCH', 'FVG', 'Sweep'],
    toggles: { ...noTog, bos: true, choch: true, fvg: true, sweep: true },
    advanced: {
      ...baseAdvanced,
      bosSensitivity: 'high',
      chochSensitivity: 'high',
      sweepSensitivity: 'high',
      fvgSensitivity: 'high',
      fvgMinSizePct: 0.03,
      sweepMinSizePct: 0.03,
      maxZones: 10,
      visualCompactLabels: true,
      batterySaver: false,
      perfMode: 'quality',
    },
  },
  {
    id: 'swing',
    label: 'Swing',
    subtitle: 'Bigger moves · 1h–1D',
    bestFor: '1h / 4h / 1D timeframes',
    description: 'Bigger structure for multi-day moves.',
    experienceLevel: 'Intermediate',
    recommendedTimeframes: ['1h', '4h', '1D', '1W'],
    signalsIncluded: ['BOS', 'CHoCH', 'Bullish OB', 'Bearish OB'],
    toggles: { ...noTog, bos: true, choch: true, obBull: true, obBear: true },
    advanced: {
      ...baseAdvanced,
      bosSensitivity: 'low',
      chochSensitivity: 'low',
      fvgMinSizePct: 0.1,
      maxZones: 8,
      obEnabled: true,
      bosMax: 8, chochMax: 6, obMax: 8,
    },
  },
];

export function getPreset(id: SmcPresetId | null | undefined): SmcPresetDef | null {
  return SMC_PRESETS.find(p => p.id === id) ?? null;
}

export const DEFAULT_ADVANCED = baseAdvanced;

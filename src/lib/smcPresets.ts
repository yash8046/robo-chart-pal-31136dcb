import type { SmcAdvanced, SmcPresetId, SmcToggles } from './smcTypes';

export interface SmcPresetDef {
  id: SmcPresetId;
  label: string;
  subtitle: string;
  bestFor: string;
  recommended?: boolean;
  toggles: SmcToggles;
  advanced: SmcAdvanced;
}

const baseAdvanced: SmcAdvanced = {
  bosSensitivity: 'med',
  fvgMinSizePct: 0.05,
  maxZones: 12,
  autoCleanOldSignals: true,
  mtfConfirm: false,
  showLabels: true,
  compactMode: false,
};

const noTog: SmcToggles = {
  bos: false, choch: false, fvg: false, sweep: false,
  equalHL: false, obBull: false, obBear: false,
};

export const SMC_PRESETS: SmcPresetDef[] = [
  {
    id: 'beginner', label: 'Beginner', subtitle: 'BOS · Trend Shift',
    bestFor: 'Just learning structure',
    toggles: { ...noTog, bos: true, choch: true },
    advanced: { ...baseAdvanced, maxZones: 6, compactMode: true },
  },
  {
    id: 'balanced', label: 'Balanced', subtitle: 'BOS · Trend Shift · Imbalance · Sweep',
    bestFor: 'Best for most traders', recommended: true,
    toggles: { ...noTog, bos: true, choch: true, fvg: true, sweep: true },
    advanced: { ...baseAdvanced },
  },
  {
    id: 'advanced', label: 'Advanced', subtitle: 'Everything on',
    bestFor: 'Experienced traders',
    toggles: { bos: true, choch: true, fvg: true, sweep: true, equalHL: true, obBull: true, obBear: true },
    advanced: { ...baseAdvanced, bosSensitivity: 'high', maxZones: 18 },
  },
  {
    id: 'scalping', label: 'Scalping', subtitle: 'Tight zones · 1m–5m',
    bestFor: '1m / 3m / 5m timeframes',
    toggles: { ...noTog, bos: true, choch: true, fvg: true, sweep: true },
    advanced: { ...baseAdvanced, bosSensitivity: 'high', fvgMinSizePct: 0.03, maxZones: 10 },
  },
  {
    id: 'swing', label: 'Swing', subtitle: 'Bigger moves · 1h–1D',
    bestFor: '1h / 4h / 1D timeframes',
    toggles: { ...noTog, bos: true, choch: true, obBull: true, obBear: true },
    advanced: { ...baseAdvanced, bosSensitivity: 'low', fvgMinSizePct: 0.1, maxZones: 8 },
  },
];

export function getPreset(id: SmcPresetId | null | undefined): SmcPresetDef | null {
  return SMC_PRESETS.find(p => p.id === id) ?? null;
}

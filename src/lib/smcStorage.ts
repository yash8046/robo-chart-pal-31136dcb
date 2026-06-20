import { SMC_PRESETS, getPreset } from './smcPresets';
import type { SmcSettings } from './smcTypes';

const ROOT_KEY = 'smc_settings_v1';

const DEFAULT_SETTINGS: SmcSettings = {
  enabled: false,
  mode: 'preset',
  preset: 'balanced',
  toggles: getPreset('balanced')!.toggles,
  advanced: getPreset('balanced')!.advanced,
  onboardingSeenAt: null,
};

function scopedKey(scope: string) {
  return `${ROOT_KEY}::${scope}`;
}

export function loadSmcSettings(symbol?: string, timeframe?: string): SmcSettings {
  if (typeof localStorage === 'undefined') return DEFAULT_SETTINGS;
  try {
    const scoped = symbol && timeframe ? localStorage.getItem(scopedKey(`${symbol}:${timeframe}`)) : null;
    const def = localStorage.getItem(scopedKey('default'));
    const raw = scoped ?? def;
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<SmcSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      toggles: { ...DEFAULT_SETTINGS.toggles, ...(parsed.toggles || {}) },
      advanced: { ...DEFAULT_SETTINGS.advanced, ...(parsed.advanced || {}) },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSmcSettings(settings: SmcSettings, symbol?: string, timeframe?: string) {
  if (typeof localStorage === 'undefined') return;
  try {
    const json = JSON.stringify(settings);
    localStorage.setItem(scopedKey('default'), json);
    if (symbol && timeframe) localStorage.setItem(scopedKey(`${symbol}:${timeframe}`), json);
  } catch {}
}

export { DEFAULT_SETTINGS as DEFAULT_SMC_SETTINGS };

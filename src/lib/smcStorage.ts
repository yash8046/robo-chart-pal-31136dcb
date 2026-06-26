import { DEFAULT_ADVANCED, getPreset } from './smcPresets';
import type { SmcAdvanced, SmcProfile, SmcSettings } from './smcTypes';

const ROOT_KEY = 'smc_settings_v1';
const PROFILES_KEY = 'smc_profiles_v1';
const UID_KEY = 'smc_uid_v1';
const MAX_PROFILES = 10;

const DEFAULT_SETTINGS: SmcSettings = {
  enabled: false,
  mode: 'preset',
  preset: 'balanced',
  toggles: getPreset('balanced')!.toggles,
  advanced: { ...DEFAULT_ADVANCED, ...getPreset('balanced')!.advanced },
  onboardingSeenAt: null,
  activeProfileId: null,
};

// ─── Per-user namespacing ────────────────────────────────────────────────────
// Keys are prefixed with the signed-in user's id so a shared device doesn't
// leak SMC settings/profiles between accounts. Setter is called from
// AuthContext on auth state changes. Persisted to survive cold start before
// the auth event fires.
function currentUid(): string {
  if (typeof localStorage === 'undefined') return 'anon';
  try { return localStorage.getItem(UID_KEY) || 'anon'; } catch { return 'anon'; }
}

export function setSmcStorageUserId(uid: string | null) {
  if (typeof localStorage === 'undefined') return;
  try {
    const next = uid || 'anon';
    const prev = currentUid();
    if (prev === next) return;
    localStorage.setItem(UID_KEY, next);
    // One-shot migration: if this user has no scoped data yet but legacy
    // (un-namespaced) data exists, copy it under the new namespace.
    migrateLegacyKeysFor(next);
  } catch {}
}

function userPrefix(uid = currentUid()): string {
  return `u:${uid}`;
}

function scopedKey(scope: string): string {
  return `${ROOT_KEY}::${userPrefix()}::${scope}`;
}

function profilesKey(): string {
  return `${PROFILES_KEY}::${userPrefix()}`;
}

function migrateLegacyKeysFor(uid: string) {
  if (typeof localStorage === 'undefined') return;
  try {
    const newDefault = `${ROOT_KEY}::u:${uid}::default`;
    const legacyDefault = `${ROOT_KEY}::default`;
    if (!localStorage.getItem(newDefault) && localStorage.getItem(legacyDefault)) {
      localStorage.setItem(newDefault, localStorage.getItem(legacyDefault)!);
    }
    const newProfiles = `${PROFILES_KEY}::u:${uid}`;
    if (!localStorage.getItem(newProfiles) && localStorage.getItem(PROFILES_KEY)) {
      localStorage.setItem(newProfiles, localStorage.getItem(PROFILES_KEY)!);
    }
  } catch {}
}

function mergeAdvanced(parsed?: Partial<SmcAdvanced>): SmcAdvanced {
  const base = { ...DEFAULT_ADVANCED };
  if (!parsed) return base;
  return {
    ...base,
    ...parsed,
    colors: { ...(base.colors || {}), ...(parsed.colors || {}) },
    alerts: parsed.alerts
      ? {
          ...base.alerts!,
          ...parsed.alerts,
        }
      : base.alerts,
  };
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
      advanced: mergeAdvanced(parsed.advanced),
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

// ─── Profiles ────────────────────────────────────────────────────────────────
export function loadProfiles(): SmcProfile[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(profilesKey());
    if (!raw) return [];
    const arr = JSON.parse(raw) as SmcProfile[];
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}

export function saveProfiles(list: SmcProfile[]) {
  if (typeof localStorage === 'undefined') return;
  try { localStorage.setItem(profilesKey(), JSON.stringify(list.slice(0, MAX_PROFILES))); } catch {}
}

export function createProfile(name: string, settings: SmcSettings, scope: SmcProfile['scope'] = 'global'): SmcProfile | null {
  const list = loadProfiles();
  if (list.length >= MAX_PROFILES) return null;
  const now = Date.now();
  const p: SmcProfile = {
    id: `prof_${now}_${Math.random().toString(36).slice(2, 7)}`,
    name: name.trim() || 'Untitled profile',
    createdAt: now,
    updatedAt: now,
    scope,
    basePreset: settings.preset,
    toggles: { ...settings.toggles },
    advanced: mergeAdvanced(settings.advanced),
  };
  saveProfiles([p, ...list]);
  return p;
}

export function updateProfile(id: string, patch: Partial<SmcProfile>) {
  const list = loadProfiles();
  const idx = list.findIndex(p => p.id === id);
  if (idx < 0) return;
  list[idx] = { ...list[idx], ...patch, updatedAt: Date.now() };
  saveProfiles(list);
}

export function deleteProfile(id: string) {
  saveProfiles(loadProfiles().filter(p => p.id !== id));
}

export function duplicateProfile(id: string): SmcProfile | null {
  const list = loadProfiles();
  const p = list.find(x => x.id === id);
  if (!p || list.length >= MAX_PROFILES) return null;
  const copy: SmcProfile = {
    ...p,
    id: `prof_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: `${p.name} copy`,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  saveProfiles([copy, ...list]);
  return copy;
}

export function exportProfile(p: SmcProfile): string {
  return JSON.stringify({ schemaVersion: 1, profile: p }, null, 2);
}

export function importProfile(json: string): SmcProfile | null {
  try {
    const parsed = JSON.parse(json);
    const p = parsed.profile as SmcProfile;
    if (!p || !p.name || !p.toggles || !p.advanced) return null;
    const list = loadProfiles();
    if (list.length >= MAX_PROFILES) return null;
    const fresh: SmcProfile = {
      ...p,
      id: `prof_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      toggles: { ...p.toggles },
      advanced: mergeAdvanced(p.advanced),
    };
    saveProfiles([fresh, ...list]);
    return fresh;
  } catch { return null; }
}

export function applyProfileToSettings(settings: SmcSettings, p: SmcProfile): SmcSettings {
  return {
    ...settings,
    enabled: true,
    mode: 'custom',
    preset: p.basePreset,
    toggles: { ...p.toggles },
    advanced: mergeAdvanced(p.advanced),
    activeProfileId: p.id,
  };
}

export { DEFAULT_SETTINGS as DEFAULT_SMC_SETTINGS, MAX_PROFILES };

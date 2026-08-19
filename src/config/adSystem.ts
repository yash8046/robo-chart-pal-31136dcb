/**
 * Ad Monetization System — Single source of truth for ALL ad behavior.
 *
 * This is a CONTROL LAYER on top of `src/lib/adService.ts`. It does not replace
 * AdMob loading/showing — instead, the decision engine consults this config
 * before any ad is allowed through.
 *
 * Designed to support runtime updates, admin panel control, and future remote
 * config (Firebase/Supabase) without code changes.
 */
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export type AdPlacement =
  | 'startup'
  | 'resume'
  | 'navigation'
  | 'post_trade'
  | 'pre_action'
  | 'stock_detail_open'
  | 'reward_ai_signal'
  | 'reward_chart_explain'
  | 'reward_strategy'
  | 'reward_credits';


/**
 * Ad formats a placement can use.
 *  - `app_open`  → Google App Open Ad (native AppOpenAdManager)
 *  - `interstitial` → AdMob interstitial
 *  - `none` → placement resolves to no ad (same as disabled, but keeps history)
 */
export type AdType = 'interstitial' | 'rewarded' | 'rewarded_interstitial' | 'app_open' | 'none';

export interface PlacementConfig {
  enabled: boolean;
  adType: AdType;
  /** Cooldown between ads of THIS placement (seconds). */
  cooldownSeconds: number;
  /** 0..1 chance to actually show even when allowed. */
  probability: number;
  /** For navigation: trigger every N route changes. */
  navigationThreshold?: number;
  /** Hard cap on ads of this placement per session. */
  maxPerSession?: number;
  /** Hard cap on ads of this placement per rolling hour. */
  maxPerHour?: number;
  /** Delay before showing (ms) — useful for post-action ads. */
  delayMs?: number;
  /** If set, ad only shows when current route hash matches one of these. */
  routesIncluded?: string[];
  /** If set, ad never shows when current route hash matches one of these. */
  routesExcluded?: string[];
  /** Suppress this ad on auth/login/signup routes. */
  suppressDuringAuth?: boolean;
  /** Skip this ad for premium / ad-free users. */
  requirePremiumUserFalse?: boolean;
  /** Optional global feature-flag override (key in feature_flags table). */
  featureFlag?: string;
}

export interface FeatureFlags {
  adsEnabled: boolean;
  interstitialsEnabled: boolean;
  rewardedAdsEnabled: boolean;
  startupAdsEnabled: boolean;
  resumeAdsEnabled: boolean;
  navigationAdsEnabled: boolean;
  tradeAdsEnabled: boolean;
  preActionAdsEnabled: boolean;
  aiFeatureRewardAdsEnabled: boolean;
}

export interface GlobalSettings {
  /** Global cooldown between ANY two fullscreen ads (seconds). */
  globalCooldownSeconds: number;
  /** Hard ceiling for fullscreen ads per session (rewarded excluded). */
  maxAdsPerSession: number;
  /** Suppress ads during auth flows (login/signup/reset). */
  suppressDuringAuth: boolean;
  /** Min back-to-back gap to prevent ad spam (seconds). */
  minGapBetweenAdsSeconds: number;
  /** Block ads while a critical loading state is active. */
  blockDuringCriticalActions: boolean;
  /** Developer logging. */
  devLogging: boolean;
  /** Simulate ad show without calling AdMob (for QA). */
  simulationMode: boolean;
}

export type PresetMode = 'easy' | 'normal' | 'aggressive';

export interface AdSystemConfig {
  preset: PresetMode;
  global: GlobalSettings;
  flags: FeatureFlags;
  placements: Record<AdPlacement, PlacementConfig>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Defaults & presets
// ─────────────────────────────────────────────────────────────────────────────

const DEFAULT_FLAGS: FeatureFlags = {
  adsEnabled: true,
  interstitialsEnabled: true,
  rewardedAdsEnabled: true,
  startupAdsEnabled: true,
  resumeAdsEnabled: true,
  navigationAdsEnabled: true, // every Nth route change fires one interstitial
  tradeAdsEnabled: true,
  preActionAdsEnabled: false,
  aiFeatureRewardAdsEnabled: true,
};

const BASE_PLACEMENTS: Record<AdPlacement, PlacementConfig> = {
  startup: {
    enabled: true,
    adType: 'app_open',
    cooldownSeconds: 0,
    probability: 1,
    delayMs: 1500,
    suppressDuringAuth: true,
    requirePremiumUserFalse: true,
    maxPerSession: 1,
  },

  resume: {
    enabled: true,
    adType: 'app_open',
    cooldownSeconds: 60,
    probability: 1,
    suppressDuringAuth: true,
    requirePremiumUserFalse: true,
  },
  navigation: {
    enabled: true,
    adType: 'interstitial',
    cooldownSeconds: 20,
    probability: 1,
    navigationThreshold: 4,
    suppressDuringAuth: true,
    requirePremiumUserFalse: true,
    routesExcluded: ['/auth', '/login', '/signup', '/reset-password', '/stock/'],
  },
  post_trade: {
    enabled: true,
    adType: 'interstitial',
    cooldownSeconds: 0,
    probability: 1,
    delayMs: 1500,
    suppressDuringAuth: true,
    requirePremiumUserFalse: true,
  },
  pre_action: {
    enabled: false,
    adType: 'interstitial',
    cooldownSeconds: 45,
    probability: 0,
    delayMs: 500,
    suppressDuringAuth: true,
    requirePremiumUserFalse: true,
  },
  stock_detail_open: {
    enabled: true,
    adType: 'interstitial',
    cooldownSeconds: 90,
    probability: 0.5,
    delayMs: 600,
    suppressDuringAuth: true,
    requirePremiumUserFalse: true,
    routesIncluded: ['/stock/'],
  },

  reward_ai_signal: {
    enabled: true,
    adType: 'rewarded',
    cooldownSeconds: 0,
    probability: 1,
    // Rewarded ads are user-initiated opt-in to EARN credits. Ad-free plan
    // members (Pro/Elite) must still be able to voluntarily watch these to
    // top up credits or unlock the cash-reward flow. Do NOT block on premium.
    requirePremiumUserFalse: false,
  },
  reward_chart_explain: {
    enabled: true,
    adType: 'rewarded',
    cooldownSeconds: 0,
    probability: 1,
    requirePremiumUserFalse: false,
  },
  reward_strategy: {
    enabled: true,
    adType: 'rewarded',
    cooldownSeconds: 0,
    probability: 1,
    requirePremiumUserFalse: false,
  },
  reward_credits: {
    enabled: true,
    adType: 'rewarded',
    cooldownSeconds: 0,
    probability: 1,
    requirePremiumUserFalse: false,
  },

};

function clonePlacements(): Record<AdPlacement, PlacementConfig> {
  return JSON.parse(JSON.stringify(BASE_PLACEMENTS));
}

export const PRESETS: Record<PresetMode, { global: GlobalSettings; placementOverrides: Partial<Record<AdPlacement, Partial<PlacementConfig>>> }> = {
  easy: {
    global: {
      globalCooldownSeconds: 90,
      maxAdsPerSession: 8,
      suppressDuringAuth: true,
      minGapBetweenAdsSeconds: 30,
      blockDuringCriticalActions: true,
      devLogging: false,
      simulationMode: false,
    },
    placementOverrides: {
      navigation: { cooldownSeconds: 60, navigationThreshold: 6, probability: 0.7 },
      post_trade: { cooldownSeconds: 60, probability: 0.6 },
      pre_action: { cooldownSeconds: 90, probability: 0.3 },
      resume: { cooldownSeconds: 120 },
      startup: { delayMs: 1500 },
    },
  },
  normal: {
    global: {
      globalCooldownSeconds: 45,
      maxAdsPerSession: 20,
      suppressDuringAuth: true,
      minGapBetweenAdsSeconds: 15,
      blockDuringCriticalActions: true,
      devLogging: false,
      simulationMode: false,
    },
    placementOverrides: {
      navigation: { cooldownSeconds: 20, navigationThreshold: 4, probability: 1, enabled: true },
      post_trade: { cooldownSeconds: 0, probability: 1, enabled: true },
      pre_action: { enabled: false, probability: 0 },
      resume: { cooldownSeconds: 60, enabled: true },
      startup: { delayMs: 1500, enabled: true, maxPerSession: 1 },
    },
  },
  aggressive: {
    global: {
      globalCooldownSeconds: 15,
      maxAdsPerSession: 60,
      suppressDuringAuth: true,
      minGapBetweenAdsSeconds: 8,
      blockDuringCriticalActions: true,
      devLogging: false,
      simulationMode: false,
    },
    placementOverrides: {
      navigation: { cooldownSeconds: 10, navigationThreshold: 2, probability: 1 },
      post_trade: { cooldownSeconds: 10, probability: 1 },
      pre_action: { cooldownSeconds: 15, probability: 1 },
      resume: { cooldownSeconds: 15 },
      startup: { delayMs: 1500 },
    },
  },
};

export function buildConfigForPreset(preset: PresetMode): AdSystemConfig {
  const placements = clonePlacements();
  const overrides = PRESETS[preset].placementOverrides;
  for (const k of Object.keys(overrides) as AdPlacement[]) {
    placements[k] = { ...placements[k], ...(overrides[k] || {}) };
  }
  return {
    preset,
    global: { ...PRESETS[preset].global },
    flags: { ...DEFAULT_FLAGS },
    placements,
  };
}

const DEFAULT_CONFIG: AdSystemConfig = buildConfigForPreset('normal');

// ─────────────────────────────────────────────────────────────────────────────
// Zustand store (persisted)
// ─────────────────────────────────────────────────────────────────────────────

interface AdSystemStore extends AdSystemConfig {
  applyPreset: (preset: PresetMode) => void;
  updatePlacement: (placement: AdPlacement, patch: Partial<PlacementConfig>) => void;
  updateFeatureFlag: (key: keyof FeatureFlags, value: boolean) => void;
  updateGlobal: (patch: Partial<GlobalSettings>) => void;
  resetToDefault: () => void;
  /** Replace entire config — used by remote sync / admin panel. */
  hydrateFromRemote: (cfg: Partial<AdSystemConfig>) => void;
}

export const useAdSystem = create<AdSystemStore>()(
  persist(
    (set) => ({
      ...DEFAULT_CONFIG,
      applyPreset: (preset) => {
        const next = buildConfigForPreset(preset);
        // Preserve user's flags toggles on preset change — only reset cadence.
        set((state) => ({
          preset,
          global: next.global,
          placements: next.placements,
          flags: state.flags,
        }));
      },
      updatePlacement: (placement, patch) =>
        set((state) => ({
          placements: {
            ...state.placements,
            [placement]: { ...state.placements[placement], ...patch },
          },
        })),
      updateFeatureFlag: (key, value) =>
        set((state) => ({ flags: { ...state.flags, [key]: value } })),
      updateGlobal: (patch) =>
        set((state) => ({ global: { ...state.global, ...patch } })),
      resetToDefault: () => set({ ...DEFAULT_CONFIG }),
      hydrateFromRemote: (cfg) =>
        set((state) => ({
          ...state,
          ...cfg,
          global: { ...state.global, ...(cfg.global || {}) },
          flags: { ...state.flags, ...(cfg.flags || {}) },
          placements: { ...state.placements, ...(cfg.placements || {}) },
        })),
    }),
    {
      name: 'algoinsight_ad_system_v7',
      version: 2,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        preset: state.preset,
        global: state.global,
        flags: state.flags,
        placements: state.placements,
      }),
      migrate: (persisted: any, _version) => {
        // Re-merge default routesIncluded/routesExcluded onto persisted placements
        // so updates to default route filters (e.g. excluding /stock/ from nav ads)
        // reach users whose admin config was already cached in localStorage.
        try {
          if (persisted?.placements) {
            for (const k of Object.keys(BASE_PLACEMENTS) as AdPlacement[]) {
              const base = BASE_PLACEMENTS[k];
              const cur = persisted.placements[k] || {};
              persisted.placements[k] = {
                ...cur,
                routesIncluded: base.routesIncluded,
                routesExcluded: base.routesExcluded,
              };
            }
          }
        } catch {}
        return persisted;
      },
    },
  ),
);

/** Non-React accessor for use inside services. */
export function getAdConfig(): AdSystemConfig {
  const s = useAdSystem.getState();
  return { preset: s.preset, global: s.global, flags: s.flags, placements: s.placements };
}

// ─────────────────────────────────────────────────────────────────────────────
// Future remote-config interfaces (Firebase / Supabase / custom API)
// ─────────────────────────────────────────────────────────────────────────────

export async function syncAdConfig(): Promise<void> {
  // Hook for admin panel push — currently no-op. Wire to Supabase/RemoteConfig later.
}

export async function loadRemoteAdConfig(): Promise<Partial<AdSystemConfig> | null> {
  // Placeholder — return null until backend table is wired.
  return null;
}

export function updatePlacementConfig(placement: AdPlacement, patch: Partial<PlacementConfig>) {
  useAdSystem.getState().updatePlacement(placement, patch);
}

export function updateFeatureFlag(key: keyof FeatureFlags, value: boolean) {
  useAdSystem.getState().updateFeatureFlag(key, value);
}

// ─────────────────────────────────────────────────────────────────────────────
// Estimated monetization intensity (for UI preview)
// ─────────────────────────────────────────────────────────────────────────────

export function estimateMonetizationIntensity(cfg: AdSystemConfig = getAdConfig()): {
  score: number; // 0..100
  label: 'Minimal Ads' | 'Balanced' | 'High Monetization' | 'Very Aggressive';
} {
  if (!cfg.flags.adsEnabled) return { score: 0, label: 'Minimal Ads' };

  let score = 0;
  const intersts = (['startup', 'resume', 'navigation', 'post_trade', 'pre_action'] as AdPlacement[])
    .filter((k) => cfg.placements[k].enabled);
  score += intersts.length * 10;

  // Cooldown contribution (lower cd → higher intensity)
  const avgCd = intersts.reduce((s, k) => s + cfg.placements[k].cooldownSeconds, 0) / Math.max(1, intersts.length);
  score += Math.max(0, 30 - Math.min(30, avgCd / 4));

  // Probability contribution
  const avgProb = intersts.reduce((s, k) => s + cfg.placements[k].probability, 0) / Math.max(1, intersts.length);
  score += avgProb * 20;

  // Session cap contribution
  score += Math.min(20, cfg.global.maxAdsPerSession / 3);

  score = Math.max(0, Math.min(100, Math.round(score)));

  let label: 'Minimal Ads' | 'Balanced' | 'High Monetization' | 'Very Aggressive' = 'Minimal Ads';
  if (score >= 75) label = 'Very Aggressive';
  else if (score >= 50) label = 'High Monetization';
  else if (score >= 25) label = 'Balanced';

  return { score, label };
}

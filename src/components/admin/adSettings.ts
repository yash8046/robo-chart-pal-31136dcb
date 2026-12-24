// What the Ads page edits. The stored settings switch the same ad on and off in
// two places (a flag and the placement), so an ad could look on and never show.
// The page works with one switch per ad and stores it so that both agree.
import { buildConfigForPreset, type AdPlacement, type AdSystemConfig, type FeatureFlags } from '@/config/adSystem';

const FLAG: Record<AdPlacement, keyof FeatureFlags> = {
  startup: 'startupAdsEnabled', resume: 'resumeAdsEnabled', navigation: 'navigationAdsEnabled', stock_detail_open: 'navigationAdsEnabled',
  post_trade: 'tradeAdsEnabled', pre_action: 'preActionAdsEnabled',
  reward_ai_signal: 'aiFeatureRewardAdsEnabled', reward_chart_explain: 'aiFeatureRewardAdsEnabled', reward_strategy: 'aiFeatureRewardAdsEnabled', reward_credits: 'aiFeatureRewardAdsEnabled',
};
const KILL: Partial<Record<keyof FeatureFlags, string>> = {
  startupAdsEnabled: 'ads_startup_kill', resumeAdsEnabled: 'ads_resume_kill', navigationAdsEnabled: 'ads_navigation_kill', tradeAdsEnabled: 'ads_trade_kill',
  preActionAdsEnabled: 'ads_pre_action_kill', aiFeatureRewardAdsEnabled: 'ads_ai_reward_kill',
};
const PLACEMENTS = Object.keys(FLAG) as AdPlacement[];
export const isRewarded = (placement: AdPlacement) => placement.startsWith('reward_');

/** Feature flags that stop this ad while they are on, whatever this page says. */
export function killFlags(placement: AdPlacement, adType: string): string[] {
  return [KILL[FLAG[placement]]!, ...(isRewarded(placement) ? ['ads_rewarded_kill'] : adType === 'interstitial' ? ['ads_interstitials_kill'] : [])];
}

/** Fills in missing values and moves every "off" into the placement itself. */
export function toEditable(stored: Partial<AdSystemConfig>): AdSystemConfig {
  const base = buildConfigForPreset(stored.preset ?? 'normal');
  const flags = { ...base.flags, ...stored.flags };
  const placements = { ...base.placements };
  for (const p of PLACEMENTS) {
    const cfg = { ...base.placements[p], ...stored.placements?.[p] };
    const typeOn = isRewarded(p) ? flags.rewardedAdsEnabled : cfg.adType !== 'interstitial' || flags.interstitialsEnabled;
    cfg.enabled = cfg.enabled && cfg.adType !== 'none' && flags[FLAG[p]] && typeOn && (isRewarded(p) || cfg.probability > 0);
    placements[p] = cfg;
  }
  return {
    preset: base.preset,
    global: { ...base.global, ...stored.global },
    placements,
    flags: { ...Object.fromEntries(Object.keys(flags).map((k) => [k, true])), adsEnabled: flags.adsEnabled } as FeatureFlags,
  };
}

/** Turns one ad on or off so that it really shows or really stays away. */
export function switchPlacement(config: AdSystemConfig, placement: AdPlacement, enabled: boolean): AdSystemConfig {
  const cfg = config.placements[placement];
  const adType = enabled && cfg.adType === 'none' ? 'app_open' : cfg.adType;
  const probability = enabled && !isRewarded(placement) && cfg.probability <= 0 ? 1 : cfg.probability;
  return { ...config, placements: { ...config.placements, [placement]: { ...cfg, enabled, adType, probability } } };
}

/** Takes the times and chances of a preset and keeps which ads are on. */
export function applyPreset(config: AdSystemConfig, preset: AdSystemConfig['preset']): AdSystemConfig {
  const next = buildConfigForPreset(preset);
  const placements = { ...next.placements };
  for (const p of PLACEMENTS) {
    const old = config.placements[p];
    placements[p] = { ...next.placements[p], enabled: old.enabled, adType: old.adType, probability: next.placements[p].probability || old.probability };
  }
  return { ...config, preset, placements, global: { ...next.global, devLogging: config.global.devLogging, simulationMode: config.global.simulationMode } };
}

/**
 * Ad Decision Engine — central gatekeeper for every ad placement.
 *
 * All ad-show entry points in `src/lib/adService.ts` consult this engine
 * before contacting AdMob. The engine applies:
 *   • global feature flags
 *   • per-placement enabled / cooldown / probability
 *   • route include/exclude filters
 *   • session + hourly caps
 *   • back-to-back / global cooldown safety
 *   • premium / ad-free user exclusion
 *   • auth-flow suppression
 */
import {
  getAdConfig,
  type AdPlacement,
  type FeatureFlags,
  type PlacementConfig,
} from '@/config/adSystem';
import { isFeatureEnabled } from '@/lib/featureFlags';
import { isGuestMode } from '@/lib/guestMode';

export interface DecisionResult {
  allow: boolean;
  reason?: string;
  delayMs?: number;
}

interface PlacementStats {
  lastShownAt: number;
  sessionCount: number;
  hourTimestamps: number[];
}

const stats: Record<string, PlacementStats> = {};
let lastAnyAdAt = 0;
let totalSessionAdCount = 0;
let navCount = 0;
let criticalActionDepth = 0;
let onboardingActive = false;
const onboardingListeners = new Set<() => void>();

/**
 * While true, all ads are suppressed — used during the guided tour and the
 * first-run onboarding wizard (before the user picks an account region).
 */
export function setOnboardingActive(on: boolean) {
  if (onboardingActive === on) return;
  onboardingActive = on;
  onboardingListeners.forEach((listener) => listener());
}
export function isOnboardingActive() { return onboardingActive; }
export function subscribeOnboardingActive(listener: () => void): () => void {
  onboardingListeners.add(listener);
  return () => { onboardingListeners.delete(listener); };
}

function statsFor(p: AdPlacement): PlacementStats {
  if (!stats[p]) stats[p] = { lastShownAt: 0, sessionCount: 0, hourTimestamps: [] };
  return stats[p];
}

function pruneHourly(s: PlacementStats) {
  const cutoff = Date.now() - 3_600_000;
  s.hourTimestamps = s.hourTimestamps.filter((t) => t > cutoff);
}

function currentHash(): string {
  if (typeof window === 'undefined') return '';
  return window.location.hash || '';
}

function isAuthRoute(): boolean {
  return /\/(auth|login|signup|reset-password)/i.test(currentHash());
}

function routeMatches(patterns?: string[]): boolean {
  if (!patterns || patterns.length === 0) return false;
  const hash = currentHash().toLowerCase();
  return patterns.some((p) => hash.includes(p.toLowerCase()));
}

// ─── Feature flag mapping ─────────────────────────────────────────────────
// Remote kill-switch keys for each global flag (admin-controlled, real-time).
// If the kill flag is enabled in feature_flags, it OVERRIDES the local flag.
const FLAG_KILL_MAP: Record<keyof FeatureFlags, string> = {
  adsEnabled: 'ads_global_kill',
  interstitialsEnabled: 'ads_interstitials_kill',
  rewardedAdsEnabled: 'ads_rewarded_kill',
  startupAdsEnabled: 'ads_startup_kill',
  resumeAdsEnabled: 'ads_resume_kill',
  navigationAdsEnabled: 'ads_navigation_kill',
  tradeAdsEnabled: 'ads_trade_kill',
  preActionAdsEnabled: 'ads_pre_action_kill',
  aiFeatureRewardAdsEnabled: 'ads_ai_reward_kill',
};

function effectiveFlag(key: keyof FeatureFlags, local: boolean): boolean {
  if (isFeatureEnabled(FLAG_KILL_MAP[key], false)) return false;
  return local;
}

function flagForPlacement(placement: AdPlacement, flags: FeatureFlags, cfg: PlacementConfig): boolean {
  if (!effectiveFlag('adsEnabled', flags.adsEnabled)) return false;

  // `none` → explicitly configured off for this placement.
  if (cfg.adType === 'none') return false;

  // App Open ads are their own format — they are NOT gated by the
  // interstitial master flag (that mismatch used to silently swap formats).
  // Master type flags
  if (cfg.adType === 'interstitial' && !effectiveFlag('interstitialsEnabled', flags.interstitialsEnabled)) return false;
  if (cfg.adType === 'rewarded' && !effectiveFlag('rewardedAdsEnabled', flags.rewardedAdsEnabled)) return false;
  if (cfg.adType === 'rewarded_interstitial' && !effectiveFlag('interstitialsEnabled', flags.interstitialsEnabled)) return false;

  switch (placement) {
    case 'startup': return effectiveFlag('startupAdsEnabled', flags.startupAdsEnabled);
    case 'resume': return effectiveFlag('resumeAdsEnabled', flags.resumeAdsEnabled);
    case 'navigation': return effectiveFlag('navigationAdsEnabled', flags.navigationAdsEnabled);
    case 'post_trade': return effectiveFlag('tradeAdsEnabled', flags.tradeAdsEnabled);
    case 'pre_action': return effectiveFlag('preActionAdsEnabled', flags.preActionAdsEnabled);
    case 'stock_detail_open': return effectiveFlag('navigationAdsEnabled', flags.navigationAdsEnabled);
    case 'reward_ai_signal':
    case 'reward_chart_explain':
    case 'reward_strategy':
    case 'reward_credits':
      return effectiveFlag('aiFeatureRewardAdsEnabled', flags.aiFeatureRewardAdsEnabled);
  }
}


function logSkip(placement: AdPlacement, reason: string) {
  const { global } = getAdConfig();
  if (global.devLogging) {
    // eslint-disable-next-line no-console
    console.log(`[Ads] ${placement} skipped: ${reason}`);
  }
}

function logTrigger(placement: AdPlacement) {
  const { global } = getAdConfig();
  if (global.devLogging) {
    // eslint-disable-next-line no-console
    console.log(`[Ads] ${placement} triggered`);
  }
}

// ─── Public API ──────────────────────────────────────────────────────────

/** Mark a critical UI action so ads are blocked while it runs. */
export function beginCriticalAction() { criticalActionDepth++; }
export function endCriticalAction() { criticalActionDepth = Math.max(0, criticalActionDepth - 1); }

/** Returns whether an ad is allowed RIGHT NOW for the given placement. */
export function canShowAd(placement: AdPlacement, opts: { isAdFree?: boolean } = {}): DecisionResult {
  const { flags, global, placements } = getAdConfig();
  const cfg = placements[placement];
  if (!cfg) return { allow: false, reason: 'unknown-placement' };

  if (!cfg.enabled) { logSkip(placement, 'placement-disabled'); return { allow: false, reason: 'placement-disabled' }; }
  if (onboardingActive) { logSkip(placement, 'onboarding-active'); return { allow: false, reason: 'onboarding-active' }; }
  if (!flagForPlacement(placement, flags, cfg)) { logSkip(placement, 'feature-flag'); return { allow: false, reason: 'feature-flag' }; }

  // Optional remote feature flag (Supabase admin)
  if (cfg.featureFlag && !isFeatureEnabled(cfg.featureFlag, true)) {
    logSkip(placement, `remote-flag:${cfg.featureFlag}`);
    return { allow: false, reason: 'remote-flag' };
  }

  // Rewarded ads are opt-in (user taps "Watch ad" to earn), so a paid ad-free
  // plan never blocks them — even if a saved remote config says otherwise.
  if (cfg.adType !== 'rewarded' && cfg.requirePremiumUserFalse && opts.isAdFree) {
    logSkip(placement, 'premium-user');
    return { allow: false, reason: 'premium-user' };
  }

  if ((cfg.suppressDuringAuth ?? global.suppressDuringAuth) && isAuthRoute()) {
    logSkip(placement, 'auth-route'); return { allow: false, reason: 'auth-route' };
  }

  if (global.blockDuringCriticalActions && criticalActionDepth > 0) {
    logSkip(placement, 'critical-action'); return { allow: false, reason: 'critical-action' };
  }

  if (cfg.routesIncluded && cfg.routesIncluded.length > 0 && !routeMatches(cfg.routesIncluded)) {
    logSkip(placement, 'route-not-included'); return { allow: false, reason: 'route-not-included' };
  }
  if (routeMatches(cfg.routesExcluded)) {
    logSkip(placement, 'route-excluded'); return { allow: false, reason: 'route-excluded' };
  }

  const isRewarded = cfg.adType === 'rewarded';

  // Probability — rewarded ads are user-initiated and bypass probability.
  // Strict zero → never show. Otherwise sample.
  if (!isRewarded && (cfg.probability ?? 0) <= 0) {
    logSkip(placement, 'probability-zero'); return { allow: false, reason: 'probability-zero' };
  }
  if (!isRewarded && cfg.probability < 1 && Math.random() >= cfg.probability) {
    logSkip(placement, 'probability'); return { allow: false, reason: 'probability' };
  }

  const s = statsFor(placement);
  pruneHourly(s);

  // Per-placement cooldown
  if (cfg.cooldownSeconds > 0 && s.lastShownAt > 0 &&
      Date.now() - s.lastShownAt < cfg.cooldownSeconds * 1000) {
    logSkip(placement, 'cooldown'); return { allow: false, reason: 'cooldown' };
  }

  // Per-placement session cap
  if (cfg.maxPerSession != null && s.sessionCount >= cfg.maxPerSession) {
    logSkip(placement, 'placement-session-cap'); return { allow: false, reason: 'placement-session-cap' };
  }

  // Per-placement hourly cap
  if (cfg.maxPerHour != null && s.hourTimestamps.length >= cfg.maxPerHour) {
    logSkip(placement, 'placement-hour-cap'); return { allow: false, reason: 'placement-hour-cap' };
  }

  // Global rules — rewarded ads are user-initiated, exempt from session ceiling
  // and from the global cooldown / min-gap guards (those are anti-spam for
  // involuntary interstitials only).
  if (!isRewarded) {
    if (totalSessionAdCount >= global.maxAdsPerSession) {
      logSkip(placement, 'global-session-cap'); return { allow: false, reason: 'global-session-cap' };
    }
    if (global.globalCooldownSeconds > 0 && lastAnyAdAt > 0 &&
        Date.now() - lastAnyAdAt < global.globalCooldownSeconds * 1000) {
      logSkip(placement, 'global-cooldown'); return { allow: false, reason: 'global-cooldown' };
    }
    if (global.minGapBetweenAdsSeconds > 0 && lastAnyAdAt > 0 &&
        Date.now() - lastAnyAdAt < global.minGapBetweenAdsSeconds * 1000) {
      logSkip(placement, 'global-min-gap'); return { allow: false, reason: 'global-min-gap' };
    }
  }


  return { allow: true, delayMs: cfg.delayMs };
}

/** Record that an ad was actually shown for this placement. */
export function recordImpression(placement: AdPlacement) {
  const s = statsFor(placement);
  s.lastShownAt = Date.now();
  s.sessionCount++;
  s.hourTimestamps.push(Date.now());
  pruneHourly(s);

  const { placements } = getAdConfig();
  if (placements[placement]?.adType !== 'rewarded') {
    lastAnyAdAt = Date.now();
    totalSessionAdCount++;
  }
  logTrigger(placement);
}

// ─── Specialised helpers ─────────────────────────────────────────────────
export function shouldShowStartupAd(opts?: { isAdFree?: boolean }) { return canShowAd('startup', opts); }
export function shouldShowResumeAd(opts?: { isAdFree?: boolean })  { return canShowAd('resume', opts); }
export function shouldShowTradeAd(opts?: { isAdFree?: boolean })   { return canShowAd('post_trade', opts); }
export function shouldShowPreActionAd(opts?: { isAdFree?: boolean }) { return canShowAd('pre_action', opts); }

/** Track a navigation. Returns a decision to show a navigation interstitial. */
export function shouldShowNavigationAd(opts?: { isAdFree?: boolean }): DecisionResult {
  const { placements } = getAdConfig();
  const cfg = placements.navigation;
  navCount++;
  const threshold = cfg.navigationThreshold ?? 3;
  if (navCount < threshold) return { allow: false, reason: 'nav-threshold' };
  const decision = canShowAd('navigation', opts);
  if (decision.allow) navCount = 0;
  return decision;
}

// ─── Dev tools ───────────────────────────────────────────────────────────
export function getAdEngineStats() {
  return {
    totalSessionAdCount,
    lastAnyAdAt,
    navCount,
    criticalActionDepth,
    perPlacement: { ...stats },
  };
}

export function resetAdEngineStats() {
  for (const k of Object.keys(stats)) delete stats[k];
  totalSessionAdCount = 0;
  lastAnyAdAt = 0;
  navCount = 0;
}

if (typeof window !== 'undefined') {
  (window as any).__adEngine = { stats: getAdEngineStats, reset: resetAdEngineStats, canShowAd };
}

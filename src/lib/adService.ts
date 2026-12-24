import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * Every AdMob surface in this file (App Open native plugin, interstitials,
 * rewarded) is implemented for Android only. iOS ships without AdMob, so all
 * of these guards must be platform-specific — calling an unimplemented plugin
 * on iOS throws at runtime.
 */
const isAndroidNative = (): boolean => {
  try { return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'; }
  catch { return false; }
};
import {
  AdMob,
  AdOptions,
  InterstitialAdPluginEvents,
  RewardAdOptions,
  RewardAdPluginEvents,
} from '@capacitor-community/admob';
import { isAdFreeCached, isAdFreeUser } from '@/lib/billingService';
import { isFeatureEnabled } from '@/lib/featureFlags';
import { isGuestMode } from '@/lib/guestMode';
import { isAdOverlayHidden } from '@/lib/nativeAdOverlayVisibility';

import {
  canShowAd as engineCanShowAd,
  recordImpression as engineRecord,
  shouldShowNavigationAd as engineShouldShowNavAd,
  shouldShowStartupAd as engineShouldShowStartupAd,
  shouldShowResumeAd as engineShouldShowResumeAd,
  resetAdEngineStats as engineResetStats,
} from '@/services/adDecisionEngine';

import { getAdConfig, useAdSystem } from '@/config/adSystem';
import type { AdPlacement } from '@/config/adSystem';

interface AppOpenAdPlugin {
  preloadAd(opts?: { adUnitId?: string }): Promise<{ loaded: boolean }>;
  showAdIfAvailable(): Promise<{ shown: boolean }>;
  setAdFree(opts: { adFree: boolean }): Promise<{ adFree: boolean }>;
  setSuppressed(opts: { suppressed: boolean }): Promise<{ suppressed: boolean }>;
  setAutoShow(opts: { startup: boolean; resume: boolean }): Promise<{ startup: boolean; resume: boolean }>;
  /** Native gate: no App Open ad ever shows unless this is true (persisted, default false). */
  setSignedIn(opts: { signedIn: boolean }): Promise<{ signedIn: boolean }>;
}
const AppOpenAd = registerPlugin<AppOpenAdPlugin>('AppOpenAd');

function isStockDetailRoute(): boolean {
  if (typeof window === 'undefined') return false;
  return /#\/stock\//i.test(window.location.hash || '');
}

function shouldSuppressNativeAppOpenForRoute(): boolean {
  try {
    const cfg = getAdConfig().placements.stock_detail_open;
    return isStockDetailRoute() && (!cfg?.enabled || (cfg.probability ?? 0) <= 0);
  } catch {
    return false;
  }
}

/** Why App Open is held back. Separate reasons, so a closing dialog cannot lift the block of an ad still on screen. */
const appOpenBlocks = new Set<'overlay' | 'fullscreen' | 'route'>();
let sentSuppressed: boolean | null = null;

async function blockNativeAppOpen(reason: 'overlay' | 'fullscreen' | 'route', on: boolean): Promise<void> {
  if (on) appOpenBlocks.add(reason); else appOpenBlocks.delete(reason);
  const suppressed = appOpenBlocks.size > 0;
  if (!isNative() || suppressed === sentSuppressed) return;
  sentSuppressed = suppressed;
  try { await AppOpenAd.setSuppressed({ suppressed }); } catch { sentSuppressed = null; }
}

// A resume App Open ad must never slam over an open modal/bottom sheet
// (payment confirmation, sell sheet, AlgoBot panel…). The same signal that
// hides native ad overlays drives native App Open suppression.
if (Capacitor.isNativePlatform()) {
  import('@/lib/nativeAdOverlayVisibility')
    .then(({ subscribeAdOverlayHidden }) =>
      subscribeAdOverlayHidden((hidden) => { void blockNativeAppOpen('overlay', hidden); }),
    )
    .catch(() => {});
}


/** Sync ad-free flag down to the native App Open Ad manager (persists in SharedPreferences). */
let sentAdFree: boolean | null = null;
export async function syncAppOpenAdFree(adFree: boolean): Promise<void> {
  if (!isNative() || adFree === sentAdFree) return;
  sentAdFree = adFree;
  try { await AppOpenAd.setAdFree({ adFree }); } catch { sentAdFree = null; }
}

/**
 * Effective ad-free: true if user is pro, OR the admin "Master Ads" toggle is off,
 * OR the remote `ads_global_kill` flag is on. Used to fully suppress native App Open ads
 * (which fire from the Android lifecycle and otherwise bypass JS gates).
 */
function isEffectivelyAdFree(): boolean {
  if (isAdFreeCached()) return true;
  if (isFeatureEnabled('ads_global_kill', false)) return true;
  try {
    if (getAdConfig().flags.adsEnabled === false) return true;
  } catch {}
  return false;
}

async function syncEffectiveAdFree(): Promise<void> {
  await syncAppOpenAdFree(isEffectivelyAdFree());
}

/** A page without ads only holds App Open back. Reporting it as "ad-free" threw away the loaded ad,
 *  requested another one later, and was remembered after a restart. */
export async function syncNativeAppOpenSuppression(): Promise<void> {
  await syncEffectiveAdFree();
  await blockNativeAppOpen('route', shouldSuppressNativeAppOpenForRoute());
}

/**
 * Sync native lifecycle auto-show with the Admin Panel format.
 *
 * When the startup OR resume placement is configured as `app_open`, the native
 * AppOpenAdManager is allowed to show on its own — it is the only layer that
 * exists early enough during a cold start (JS boots seconds later, by which
 * time the cold-start window can already be gone). Native has its own
 * min-interval + suppression guards, so a later JS-driven show is a no-op.
 * When neither placement uses App Open, auto-show stays OFF.
 */
export async function syncNativeAppOpenAutoShow(): Promise<void> {
  if (!isNative()) return;
  let startup = false;
  let resume = false;
  try {
    const p = getAdConfig().placements;
    const allowed = !isEffectivelyAdFree();
    startup = allowed && !!p.startup?.enabled && p.startup?.adType === 'app_open'
      && getAdConfig().flags.startupAdsEnabled;
    resume = allowed && !!p.resume?.enabled && p.resume?.adType === 'app_open'
      && getAdConfig().flags.resumeAdsEnabled;
  } catch {}
  try { await AppOpenAd.setAutoShow({ startup, resume }); } catch {}
}

/** @deprecated kept for compatibility — now delegates to the config-driven sync. */
export async function disableNativeAppOpenAutoShow(): Promise<void> {
  await syncNativeAppOpenAutoShow();
}


export interface AdResult {
  granted: boolean;
  adShown: boolean;
  message?: string;
}

export interface StartupAdOptions {
  ignoreTimedSuppression?: boolean;
}

let isInitialized = false;
let listenersRegistered = false;
/** When each ad was loaded, 0 = none. Google rejects impressions from full-screen ads older than an hour. */
let interstitialLoadedAt = 0;
let rewardedLoadedAt = 0;
const FULLSCREEN_AD_TTL_MS = 55 * 60_000;
const isFresh = (loadedAt: number) => loadedAt > 0 && Date.now() - loadedAt < FULLSCREEN_AD_TTL_MS;
/** After a failed load the next request waits, longer each time, instead of asking on every tap. */
const NO_FILL_BACKOFF_MS = [30_000, 120_000, 600_000];
let interstitialMisses = 0;
let interstitialRetryAt = 0;
/** Longest a finished action may wait for an ad before the moment has passed. */
const INTERSTITIAL_WAIT_MS = 5_000;
const REWARDED_WAIT_MS = 12_000;
/** Settles the reward promise when the ad closes; the plugin itself only answers when a reward was earned. */
let settleReward: ((earned: boolean) => void) | null = null;
let interstitialLoadInFlight: Promise<void> | null = null;
let rewardedLoadInFlight: Promise<void> | null = null;
let isAnyAdShowing = false;

/**
 * Single choke point for "a full-screen ad is on screen".
 * Flipping this also drives the centralized banner lifecycle: every mounted
 * banner unmounts (and destroys its native view) before the interstitial
 * appears, and may only come back after it is fully dismissed.
 */
async function hideBannersBeforeFullscreen(): Promise<void> {
  setAnyAdShowing(true);
  // Give React one frame to unmount every banner (and its native view) so a
  // banner can never sit under/over the interstitial.
  await new Promise((r) => setTimeout(r, 60));
}

function setAnyAdShowing(showing: boolean) {
  if (showing === isAnyAdShowing) return;
  isAnyAdShowing = showing;
  import('@/lib/adLifecycle')
    .then((m) => (showing ? m.beginFullscreenAd() : m.endFullscreenAd()))
    .catch(() => {});
}
let lastFullscreenAdEndedAt = 0;
let adSuppressedUntil = 0;
let isUnauthenticated = true;
// True while the first-run onboarding wizard is open — sign-up is not complete.
let onboardingIncomplete = false;

function pushNativeSignedIn() {
  if (!isNative()) return;
  // Guests count as eligible: ads run in guest mode too; only the
  // login/sign-up screens themselves stay ad-free (route-level blocks).
  const signedIn = (!isUnauthenticated || isGuestMode()) && !onboardingIncomplete;
  AppOpenAd.setSignedIn({ signedIn }).catch(() => {});
}

/** Called by AuthContext to gate ads on auth state. No ads when user is signed out. */
export function setAuthenticatedForAds(authed: boolean) {
  isUnauthenticated = !authed;
  pushNativeSignedIn();
  import('@/lib/adLifecycle').then((m) => m.setAdAuthState(authed)).catch(() => {});
}

/** Called by OnboardingGate: no ad of any kind until sign-up onboarding is finished. */
export function setOnboardingIncompleteForAds(incomplete: boolean) {
  onboardingIncomplete = incomplete;
  pushNativeSignedIn();
}
let skipStartupAdsUntil = 0;

// ─── Frequency‑cap state ───
let sessionAdCount = 0;
let lastAdShownAt = 0;

// ─── Ad Mode (Normal / Medium / Aggressive) ───
export type AdMode = 'normal' | 'medium' | 'aggressive';
const AD_MODE_KEY = 'algoinsight_ad_mode';

interface AdConfig {
  maxAdsPerSession: number;
  globalCooldownMs: number;
  resumeMinAwayMs: number;
  startupDelayMs: number;
  navAdInterval: number;
  navAdCooldownMs: number;
  postActionDelayMs: number;
}

const AD_PRESETS: Record<AdMode, AdConfig> = {
  normal: {
    maxAdsPerSession: 10,
    globalCooldownMs: 60_000,
    resumeMinAwayMs: 30_000,
    startupDelayMs: 12_000,
    navAdInterval: 6,
    navAdCooldownMs: 15_000,
    postActionDelayMs: 5_000,
  },
  medium: {
    maxAdsPerSession: 25,
    globalCooldownMs: 30_000,
    resumeMinAwayMs: 10_000,
    startupDelayMs: 8_000,
    navAdInterval: 3,
    navAdCooldownMs: 5_000,
    postActionDelayMs: 2_500,
  },
  aggressive: {
    maxAdsPerSession: 60,
    globalCooldownMs: 12_000,
    resumeMinAwayMs: 5_000,
    startupDelayMs: 4_000,
    navAdInterval: 2,
    navAdCooldownMs: 2_500,
    postActionDelayMs: 1_000,
  },
};

let currentAdMode: AdMode = (() => {
  try {
    const v = localStorage.getItem(AD_MODE_KEY);
    if (v === 'normal' || v === 'medium' || v === 'aggressive') return v;
  } catch {}
  return 'normal';
})();

export function getAdMode(): AdMode { return currentAdMode; }
export function setAdMode(mode: AdMode) {
  currentAdMode = mode;
  try { localStorage.setItem(AD_MODE_KEY, mode); } catch {}
}
function cfg(): AdConfig { return AD_PRESETS[currentAdMode]; }

// Sync ad_mode from feature flag (admin-controlled, realtime)
import('@/lib/featureFlags').then(({ flagStore }) => {
  flagStore.subscribe((flags) => {
    const v = flags.ad_mode?.value;
    if (v === 'normal' || v === 'medium' || v === 'aggressive') {
      currentAdMode = v;
      try { localStorage.setItem(AD_MODE_KEY, v); } catch {}
    }
  });
}).catch(() => {});


/** Suppress all interstitial/startup/resume ads for a duration (e.g. after login). */
export function suppressAdsFor(ms: number) {
  adSuppressedUntil = Date.now() + ms;
}

export function skipStartupAdsFor(ms: number) {
  skipStartupAdsUntil = Date.now() + ms;
}

/** Returns true if ads must NOT show right now (auth pages or timed suppression). */
function isAdSuppressed(): boolean {
  // Guests count as eligible — ads run in guest mode (only the login /
  // sign-up screens stay ad-free, enforced by the hash check below).
  if (isUnauthenticated && !isGuestMode()) return true;
  if (onboardingIncomplete) return true;
  if (Date.now() < adSuppressedUntil) return true;
  // STRICT: Never show ads on auth/login/signup pages
  const hash = (typeof window !== 'undefined' && window.location.hash) || '';
  if (/\/(auth|login|signup|reset-password)/i.test(hash)) return true;
  return false;
}

const USE_TEST_ADS = false; // Production ads enabled for live release
const RESUME_SUPPRESSION_MS = 3000;

const PRODUCTION_AD_UNITS = {
  interstitial: 'ca-app-pub-8367984144739081/7653194773',
  rewarded: 'ca-app-pub-8367984144739081/5710658769',
  native: 'ca-app-pub-8367984144739081/6950227741',
};

const TEST_AD_UNITS = {
  interstitial: 'ca-app-pub-3940256099942544/1033173712',
  rewarded: 'ca-app-pub-3940256099942544/5224354917',
  native: 'ca-app-pub-3940256099942544/2247696110',
};

// iOS production units (AdMob iOS app ca-app-pub-8367984144739081~5570241003).
// Android unit IDs never fill on iOS, so iOS gets its own set.
const IOS_PRODUCTION_AD_UNITS = {
  interstitial: 'ca-app-pub-8367984144739081/7364387600',
  rewarded: 'ca-app-pub-8367984144739081/7252706960',
  native: 'ca-app-pub-8367984144739081/6482550775',
  appOpen: 'ca-app-pub-8367984144739081/3856387434',
};

const IOS_TEST_AD_UNITS = {
  interstitial: 'ca-app-pub-3940256099942544/4411468910',
  rewarded: 'ca-app-pub-3940256099942544/1712485313',
  native: 'ca-app-pub-3940256099942544/3986624511',
  appOpen: 'ca-app-pub-3940256099942544/5575463023',
};

/**
 * iOS debug switch. Store builds must serve real units: "Test Ad" creatives are
 * placeholder content to App Review (2.1) and earn nothing. For local device
 * testing build with VITE_IOS_TEST_ADS=1 — never tap your own production ads.
 */
const IOS_USE_TEST_ADS = import.meta.env.VITE_IOS_TEST_ADS === '1';

const isIosNative = (): boolean => {
  try { return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios'; }
  catch { return false; }
};

const AD_UNITS = isIosNative()
  ? ((USE_TEST_ADS || IOS_USE_TEST_ADS) ? IOS_TEST_AD_UNITS : IOS_PRODUCTION_AD_UNITS)
  : (USE_TEST_ADS ? TEST_AD_UNITS : PRODUCTION_AD_UNITS);


// Interstitial / rewarded run through the cross-platform AdMob plugin, so they
// work on iOS too. (The App Open + custom native-ad plugins stay Android-only
// and keep their own `isAndroidNative()` guards.)
function isNative(): boolean {
  return isAndroidNative() || isIosNative();
}

function shouldSuppressAds(): boolean {
  return isAdFreeCached();
}

function canUseAds(): boolean {
  // Remote kill switch — if admin flips this on, no ads anywhere
  if (isFeatureEnabled('ads_global_kill', false)) return false;
  // Admin "Master Ads" toggle (local persisted config) — hard off when disabled
  try { if (getAdConfig().flags.adsEnabled === false) return false; } catch {}
  // NOTE: `ad_mode` is a STRING flag (normal/medium/aggressive), not a boolean
  // enable. Don't gate on `isFeatureEnabled('ad_mode', true)` here — it caused
  // JS-side interstitials to be silently blocked whenever an admin disabled
  // the flag, while native resume ads (which bypass JS) kept playing.
  return isNative() && isInitialized && !shouldSuppressAds();
}

/**
 * Rewarded ads are OPT-IN and let users earn credits / virtual cash.
 * They must remain available to ad-free (Pro/Elite) subscribers — a paid plan
 * removes involuntary ad formats (banner, interstitial, app-open, native), NOT
 * user-initiated reward videos. Only the master kill switch or lack of native
 * SDK init disables them.
 */
function canUseRewardedAds(): boolean {
  if (isFeatureEnabled('ads_global_kill', false)) return false;
  try { if (getAdConfig().flags.adsEnabled === false) return false; } catch {}
  try { if (getAdConfig().flags.rewardedAdsEnabled === false) return false; } catch {}
  return isNative() && isInitialized;
}

/** Check session-level frequency cap + global cooldown. */
function isFrequencyCapped(): boolean {
  if (sessionAdCount >= cfg().maxAdsPerSession) return true;
  if (lastAdShownAt > 0 && Date.now() - lastAdShownAt < cfg().globalCooldownMs) return true;
  return false;
}

function recordAdImpression() {
  sessionAdCount++;
  lastAdShownAt = Date.now();
}

let nextAdIsTrade = false;
function onFullscreenAdClosed() {
  setAnyAdShowing(false);
  lastFullscreenAdEndedAt = Date.now();
  const wasTrade = nextAdIsTrade;
  nextAdIsTrade = false;
  // Occasionally surface a minimal upgrade nudge after any ad; rate prompt only after trades.
  import('@/lib/postAdPromo')
    .then(({ maybeShowPostAdPromo }) => maybeShowPostAdPromo({ wasTrade }))
    .catch(() => {});
}

/** Waits for a load, but not longer than `ms`. A late ad stays cached for the next opportunity. */
async function within(ms: number, load: Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([load.catch(() => {}), new Promise<void>((resolve) => { timer = setTimeout(resolve, ms); })]);
  clearTimeout(timer);
}

const currentRoute = () => (typeof window === 'undefined' ? '' : window.location.hash.split('?')[0]);

function registerListeners() {
  if (listenersRegistered) return;
  listenersRegistered = true;

  AdMob.addListener(InterstitialAdPluginEvents.Loaded, () => {
    interstitialLoadedAt = Date.now();
  });
  AdMob.addListener(InterstitialAdPluginEvents.Showed, () => {
    setAnyAdShowing(true);
    recordAdImpression();
  });
  AdMob.addListener(InterstitialAdPluginEvents.Dismissed, () => {
    interstitialLoadedAt = 0;
    void blockNativeAppOpen('fullscreen', false);
    onFullscreenAdClosed();
  });
  AdMob.addListener(InterstitialAdPluginEvents.FailedToShow, () => {
    interstitialLoadedAt = 0;
    void blockNativeAppOpen('fullscreen', false);
    onFullscreenAdClosed();
  });
  AdMob.addListener(InterstitialAdPluginEvents.FailedToLoad, () => {
    interstitialLoadedAt = 0;
  });

  AdMob.addListener(RewardAdPluginEvents.Loaded, () => {
    rewardedLoadedAt = Date.now();
  });
  AdMob.addListener(RewardAdPluginEvents.Showed, () => {
    setAnyAdShowing(true);
    // Rewarded ads are user-initiated, don't count toward frequency cap
  });
  AdMob.addListener(RewardAdPluginEvents.Dismissed, () => {
    // Some networks report the reward just after the ad closes.
    const settle = settleReward;
    setTimeout(() => settle?.(false), 600);
    rewardedLoadedAt = 0;
    void blockNativeAppOpen('fullscreen', false);
    onFullscreenAdClosed();
  });
  AdMob.addListener(RewardAdPluginEvents.FailedToShow, () => {
    settleReward?.(false);
    rewardedLoadedAt = 0;
    void blockNativeAppOpen('fullscreen', false);
    onFullscreenAdClosed();
  });
  AdMob.addListener(RewardAdPluginEvents.FailedToLoad, () => {
    rewardedLoadedAt = 0;
  });
}

let adPolicyWired = false;
let adSdkStarting: Promise<void> | null = null;

export async function initAdMob(): Promise<void> {
  if (!isNative()) return;
  wireAdPolicy();
  // Paid users on Android get no SDK until they ask for a rewarded ad (startAdSdk). It costs them a hidden
  // WebView, memory and network calls. refreshAdsForCurrentUser starts it when an account without a plan
  // signs in. iOS starts its SDK natively, together with the tracking question Apple requires.
  if (isAdFreeCached() && !isIosNative()) return;
  await startAdSdk();
}

/** Starts the SDK once; concurrent callers share the same start. */
function startAdSdk(): Promise<void> {
  if (!isNative() || isInitialized) return Promise.resolve();
  adSdkStarting ??= startAdSdkOnce().finally(() => { adSdkStarting = null; });
  return adSdkStarting;
}

function wireAdPolicy(): void {
  if (adPolicyWired) return;
  adPolicyWired = true;
  // Sync effective ad-free flag to native App Open Ad manager — first from cache (fast),
  // then re-sync after backend resolves (authoritative). Includes the admin Master Ads
  // toggle and the remote `ads_global_kill` flag.
  syncEffectiveAdFree();
  syncNativeAppOpenAutoShow();

  isAdFreeUser().then(() => syncEffectiveAdFree()).catch(() => {});

  // Re-sync whenever the admin toggles the Master Ads (or any ad-config) switch.
  // Also reset the engine cooldowns so the new flags/preset take effect immediately
  // (otherwise a previous ad's cooldown can block the next one for up to a minute).
  try {
    useAdSystem.subscribe((state, prev) => {
      syncEffectiveAdFree();
      syncNativeAppOpenAutoShow();

      const flagsChanged = state.flags !== prev.flags;
      const globalChanged = state.global !== prev.global;
      const presetChanged = state.preset !== prev.preset;
      const placementsChanged = state.placements !== prev.placements;
      if (flagsChanged || globalChanged || presetChanged || placementsChanged) {
        engineResetStats();
        sessionAdCount = 0;
        lastAdShownAt = 0;
        navCount = 0;
        lastNavAdShownAt = 0;
      }
    });
  } catch {}
}

async function startAdSdkOnce(): Promise<void> {
  try {
    // Wait for the native single-path SDK init to finish first. The community
    // plugin calls MobileAds.initialize() on the UI thread; entering it while
    // our background init still holds the SDK lock blocks the main thread
    // (__futex_wait_ex → ANR).
    // Both platforms expose whenAdsReady() (Android: AdsInitializer,
    // iOS: AdsBootstrap). The helper is internally bounded, so it can never
    // stall app startup.
    {
      const { waitForAdsSdkReady } = await import('@/lib/nativeAdService');
      await waitForAdsSdkReady();
    }
    // iOS App Tracking Transparency: AdsBootstrap.swift asks before starting
    // the SDK; this is the fallback if that request was dropped. AdMob links
    // ATT and Info.plist declares NSUserTrackingUsageDescription, so
    // Apple requires us to actually call requestTrackingAuthorization
    // before any tracking data is collected. Without this the reviewer
    // sees the ATT framework in use but no prompt and rejects under
    // Guideline 2.1 Performance: Information Needed (iOS submission
    // Nov 2026, rejected for exactly this on iPadOS 27.2.1).
    //
    // The request MUST run BEFORE AdMob.initialize() — initialize() can
    // start collecting the IDFA, and ATT requires consent to precede
    // collection. Status 'notDetermined' is the only state where the
    // system actually shows the prompt; the rest are no-ops.
    if (isIosNative()) {
      try {
        const tracking = await AdMob.trackingAuthorizationStatus();
        if (tracking?.status === 'notDetermined') {
          await AdMob.requestTrackingAuthorization();
        }
      } catch (e: any) {
        console.warn('ATT prompt failed:', e?.message);
      }
    }
    await AdMob.initialize({ initializeForTesting: USE_TEST_ADS || (isIosNative() && IOS_USE_TEST_ADS) });
    isInitialized = true;
    registerListeners();
  } catch (err: any) {
    console.warn('AdMob init failed:', err?.message);
  }
}

export function preloadAds(): void {
  // Compatibility entrypoint: preparation now happens only after an allowed
  // show request. Paid users can still request rewarded ads explicitly.
}

export async function refreshAdsForCurrentUser(): Promise<void> {
  // Re-evaluate ad-free status first (e.g. after sign-in or plan change): it decides whether the SDK is needed.
  try {
    await isAdFreeUser();
    await syncEffectiveAdFree();
  } catch {}
  await initAdMob();
}

async function loadInterstitialAd(): Promise<void> {
  if (!canUseAds() || isFresh(interstitialLoadedAt)) return;
  if (interstitialLoadInFlight) return interstitialLoadInFlight;
  if (Date.now() < interstitialRetryAt) return;
  interstitialLoadInFlight = prepareInterstitialAd().finally(() => { interstitialLoadInFlight = null; });
  return interstitialLoadInFlight;
}

async function prepareInterstitialAd(): Promise<void> {
  try {
    const options: AdOptions = {
      adId: AD_UNITS.interstitial,
      isTesting: USE_TEST_ADS || (isIosNative() && IOS_USE_TEST_ADS),
    };
    await AdMob.prepareInterstitial(options);
    interstitialLoadedAt = Date.now();
    interstitialMisses = 0;
  } catch (err: any) {
    interstitialLoadedAt = 0;
    interstitialRetryAt = Date.now() + NO_FILL_BACKOFF_MS[Math.min(interstitialMisses, NO_FILL_BACKOFF_MS.length - 1)];
    interstitialMisses += 1;
    console.warn('Interstitial load failed:', err?.message);
  }
}

async function loadRewardedAd(): Promise<void> {
  if (!canUseRewardedAds() || isFresh(rewardedLoadedAt)) return;
  if (rewardedLoadInFlight) return rewardedLoadInFlight;
  rewardedLoadInFlight = prepareRewardedAd().finally(() => { rewardedLoadInFlight = null; });
  return rewardedLoadInFlight;
}

async function prepareRewardedAd(): Promise<void> {
  try {
    const options: RewardAdOptions = {
      adId: AD_UNITS.rewarded,
      isTesting: USE_TEST_ADS || (isIosNative() && IOS_USE_TEST_ADS),
    };
    await AdMob.prepareRewardVideoAd(options);
    rewardedLoadedAt = Date.now();
  } catch (err: any) {
    rewardedLoadedAt = 0;
    console.warn('Rewarded ad load failed:', err?.message);
  }
}

export async function showInterstitialAd(placement: AdPlacement = 'pre_action'): Promise<AdResult> {
  if (!canUseAds()) return { granted: true, adShown: false, message: 'disabled' };
  if (isAnyAdShowing) return { granted: true, adShown: false, message: 'already-showing' };
  if (isAdSuppressed()) return { granted: true, adShown: false, message: 'suppressed' };
  // NOTE: legacy isFrequencyCapped() removed — adDecisionEngine is the single source of truth now.

  const decision = engineCanShowAd(placement, { isAdFree: isAdFreeCached() });
  if (!decision.allow) return { granted: true, adShown: false, message: decision.reason };
  return presentInterstitial(placement);
}

/**
 * The one path that loads and shows an interstitial, once the engine has said yes.
 * If the user has moved to another page or opened a dialog while it loaded, the ad is kept for the next
 * allowed moment: it must never drop onto something they have since started, and it is not requested twice.
 */
async function presentInterstitial(placement: AdPlacement): Promise<AdResult> {
  if (getAdConfig().global.simulationMode) {
    engineRecord(placement);
    return { granted: true, adShown: true, message: 'simulated' };
  }
  const route = currentRoute();
  try {
    await within(INTERSTITIAL_WAIT_MS, loadInterstitialAd());
    if (!isFresh(interstitialLoadedAt)) return { granted: true, adShown: false, message: 'not-ready' };
    if (isAnyAdShowing) return { granted: true, adShown: false, message: 'already-showing' };
    if (currentRoute() !== route || isAdOverlayHidden()) return { granted: true, adShown: false, message: 'moved-on' };

    await hideBannersBeforeFullscreen();
    await blockNativeAppOpen('fullscreen', true); // lifted by the Dismissed / FailedToShow events
    await AdMob.showInterstitial();
    interstitialLoadedAt = 0;
    engineRecord(placement);
    return { granted: true, adShown: true };
  } catch (err: any) {
    interstitialLoadedAt = 0;
    void blockNativeAppOpen('fullscreen', false);
    onFullscreenAdClosed();
    console.warn(`Interstitial (${placement}) show failed:`, err?.message);
    return { granted: true, adShown: false };
  }
}

/** Rewarded ads bypass frequency cap (user-initiated). */
const FEATURE_TO_PLACEMENT: Record<string, AdPlacement> = {
  'AI Insight': 'reward_ai_signal',
  'Stock AI Signal': 'reward_ai_signal',
  'Crypto AI Signal': 'reward_ai_signal',
  'Explain Chart': 'reward_chart_explain',
  'Strategy Builder': 'reward_strategy',
  'Earn Credits': 'reward_credits',
};

export async function showRewardedAd(feature = 'Feature'): Promise<AdResult> {
  await startAdSdk(); // off until now for paid users
  if (!canUseRewardedAds()) return { granted: true, adShown: false, message: 'disabled' };
  if (isAnyAdShowing) return { granted: true, adShown: false, message: 'already-showing' };

  const placement: AdPlacement = FEATURE_TO_PLACEMENT[feature] ?? 'reward_ai_signal';
  const decision = engineCanShowAd(placement, { isAdFree: isAdFreeCached() });
  if (!decision.allow) return { granted: true, adShown: false, message: decision.reason };

  const { global } = getAdConfig();
  if (global.simulationMode) {
    engineRecord(placement);
    return { granted: true, adShown: true, message: 'simulated' };
  }

  try {
    await within(REWARDED_WAIT_MS, loadRewardedAd());
    if (!isFresh(rewardedLoadedAt)) return { granted: true, adShown: false, message: 'not-ready' };

    await hideBannersBeforeFullscreen();
    await blockNativeAppOpen('fullscreen', true); // lifted by the Dismissed / FailedToShow events
    const earned = await new Promise<boolean>((resolve, reject) => {
      settleReward = resolve;
      AdMob.showRewardVideoAd().then(() => resolve(true), reject);
    });
    rewardedLoadedAt = 0;
    engineRecord(placement);
    return earned ? { granted: true, adShown: true } : { granted: false, adShown: true, message: 'closed-early' };
  } catch (err: any) {
    rewardedLoadedAt = 0;
    void blockNativeAppOpen('fullscreen', false);
    onFullscreenAdClosed();
    console.warn('Rewarded ad show failed:', err?.message);
    return { granted: true, adShown: false };
  } finally {
    settleReward = null;
  }
}

/** Show an interstitial AFTER a completed action (post-trade, post-backtest). */
export async function showAdAfterAction(delayMs?: number, placement: AdPlacement = 'post_trade'): Promise<AdResult> {
  if (!canUseAds()) return { granted: true, adShown: false, message: 'disabled' };
  // Callers await this, so find out first whether an ad is possible at all before holding them up.
  const possible = engineCanShowAd(placement, { isAdFree: isAdFreeCached(), rolled: true });
  if (!possible.allow) return { granted: true, adShown: false, message: possible.reason };
  const cfgPlacement = getAdConfig().placements[placement];
  const wait = delayMs ?? cfgPlacement?.delayMs ?? 2500;
  await new Promise((resolve) => setTimeout(resolve, wait));
  if (placement === 'post_trade') nextAdIsTrade = true;
  return showInterstitialAd(placement);
}

// ─── Unified action counter — every Nth meaningful action fires ONE interstitial ───
// "Meaningful actions" = AI insight clicks (stocks/crypto), Explain Chart, every
// buy/sell/bracket/limit order, SIP creation. Lowered threshold from 4 → 2 so
// users actually see post-action interstitials in addition to native resume ads.
// The decision engine still gates final delivery via per-placement + global
// cooldowns (post_trade has globalCooldown 45s under the normal preset), so
// this can never produce ad spam — only better coverage.
/** Tries an interstitial after a trade, SIP or paid action; the ad rules decide whether one shows. */
export function trackActionForAd(_action?: string, delayMs = 1500): void {
  if (!canUseAds()) return;
  showAdAfterAction(delayMs, 'post_trade').catch(() => {});
}

// ─── AI Bot interstitial — fires after every 2–3 (randomized) credit-spending requests ───
const AI_BOT_COUNTER_KEY = 'algoinsight_ai_bot_ad_counter_v1';
const AI_BOT_TARGET_KEY = 'algoinsight_ai_bot_ad_target_v1';

function pickAiBotTarget(): number {
  // Randomized between 2 and 3 (inclusive) to avoid predictable cadence.
  return 2 + Math.floor(Math.random() * 2);
}

let aiBotCounter: number = (() => {
  try { return Number(localStorage.getItem(AI_BOT_COUNTER_KEY) || 0) || 0; } catch { return 0; }
})();
let aiBotTarget: number = (() => {
  try {
    const n = Number(localStorage.getItem(AI_BOT_TARGET_KEY) || 0);
    if (n === 2 || n === 3) return n;
  } catch {}
  const t = pickAiBotTarget();
  try { localStorage.setItem(AI_BOT_TARGET_KEY, String(t)); } catch {}
  return t;
})();

/**
 * Call after a successful AI Bot request that consumed credits.
 * Increments the counter; when it hits a randomized 2–3 target it shows an
 * interstitial (subject to the decision engine's caps + cooldowns) then resets.
 * Skipped during critical actions / streaming / ad-free.
 */
export function trackAiBotRequestForAd(): void {
  if (!canUseAds()) return;
  if (isAnyAdShowing) return;
  aiBotCounter += 1;
  try { localStorage.setItem(AI_BOT_COUNTER_KEY, String(aiBotCounter)); } catch {}

  if (aiBotCounter < aiBotTarget) return;

  // Reset counter + pick a new random target BEFORE attempting to show, so the
  // cadence stays randomized even if the engine declines this attempt.
  aiBotCounter = 0;
  aiBotTarget = pickAiBotTarget();
  try {
    localStorage.setItem(AI_BOT_COUNTER_KEY, '0');
    localStorage.setItem(AI_BOT_TARGET_KEY, String(aiBotTarget));
  } catch {}

  // Small delay so the user sees the response settle before the ad appears.
  setTimeout(() => {
    showInterstitialAd('post_trade').catch(() => {});
  }, 1200);
}

/** @deprecated — Use showAdAfterAction instead. Kept for backward compat. */
export async function showAdBeforeAction(): Promise<AdResult> {
  return showAdAfterAction(undefined, 'pre_action');
}

export async function showRewardedInterstitialAfterExecution(delayMs = 5000): Promise<AdResult> {
  return showAdAfterAction(delayMs, 'post_trade');
}

export async function showTradeAdBeforeExecution(): Promise<AdResult> {
  return showAdAfterAction(undefined, 'post_trade');
}

export async function showStartupInterstitialAd(options: StartupAdOptions = {}): Promise<AdResult> {
  if ((isUnauthenticated && !isGuestMode()) || onboardingIncomplete) return { granted: true, adShown: false, message: 'signed-out' };
  if (!isNative() || !isInitialized) return { granted: true, adShown: false, message: 'disabled' };
  const ignoreTimedSuppression = options.ignoreTimedSuppression === true;
  if (ignoreTimedSuppression) {
    // Startup ads are intentionally tied to the first authenticated stock-page paint.
    // Auth/login suppression is still respected by route + auth checks, but stale
    // timed suppressions from the login screen must not consume the one startup attempt.
    adSuppressedUntil = 0;
    skipStartupAdsUntil = 0;
  } else if (Date.now() < skipStartupAdsUntil) {
    return { granted: true, adShown: false, message: 'fresh-login-skip' };
  }

  const startupCfg = getAdConfig().placements.startup;
  await new Promise((resolve) => setTimeout(resolve, startupCfg.delayMs ?? cfg().startupDelayMs));
  if (!ignoreTimedSuppression && Date.now() < skipStartupAdsUntil) {
    return { granted: true, adShown: false, message: 'fresh-login-skip' };
  }

  try {
    const adFree = await isAdFreeUser();
    if (adFree) return { granted: true, adShown: false, message: 'pro-user' };
  } catch {}

  if (isAnyAdShowing) return { granted: true, adShown: false, message: 'already-showing' };

  const decision = engineShouldShowStartupAd({ isAdFree: isAdFreeCached() });
  if (!decision.allow) return { granted: true, adShown: false, message: decision.reason };

  if (!canUseAds() || isAdSuppressed()) return { granted: true, adShown: false, message: 'suppressed' };
  return presentInterstitial('startup');
}

// Track when app went to background for resume ad logic
let lastBackgroundedAt = 0;
export function recordAppBackgrounded() {
  lastBackgroundedAt = Date.now();
}

export async function showResumeInterstitialAd(): Promise<AdResult> {
  if (!isNative() || !isInitialized) return { granted: true, adShown: false, message: 'disabled' };

  try {
    const adFree = await isAdFreeUser();
    if (adFree) return { granted: true, adShown: false, message: 'pro-user' };
  } catch {}

  if (isAnyAdShowing) return { granted: true, adShown: false, message: 'already-showing' };
  if (Date.now() - lastFullscreenAdEndedAt < RESUME_SUPPRESSION_MS) {
    return { granted: true, adShown: false, message: 'resume-suppressed' };
  }
  if (lastBackgroundedAt > 0 && Date.now() - lastBackgroundedAt < cfg().resumeMinAwayMs) {
    return { granted: true, adShown: false, message: 'quick-switch-suppressed' };
  }

  const decision = engineShouldShowResumeAd({ isAdFree: isAdFreeCached() });
  if (!decision.allow) return { granted: true, adShown: false, message: decision.reason };

  if (!canUseAds() || isAdSuppressed()) return { granted: true, adShown: false, message: 'suppressed' };
  return presentInterstitial('resume');
}

// ─── Native App Open Ads ───
// Android ProcessLifecycleOwner owns App Open display timing. JS hydrates the
// Admin policy and keeps the native cache warm, but never races a second show.

export async function preloadAppOpenAd(): Promise<void> {
  if (!isNative()) return;
  if (isEffectivelyAdFree()) return;
  if (isAdSuppressed() || isAnyAdShowing || isAdOverlayHidden()) return;
  if (placementFormat('startup') !== 'app_open' && placementFormat('resume') !== 'app_open') return;
  // Android reads its unit from native config; iOS takes it from JS so the
  // test/production unit stays configurable in this one file.
  try { await AppOpenAd.preloadAd(isIosNative() ? { adUnitId: (AD_UNITS as any).appOpen } : undefined); } catch {}
}

async function showAppOpenAd(placement: 'startup' | 'resume'): Promise<AdResult> {
  if ((isUnauthenticated && !isGuestMode()) || onboardingIncomplete) return { granted: true, adShown: false, message: 'signed-out' };
  if (!isNative()) return { granted: true, adShown: false, message: 'disabled' };
  if (isAnyAdShowing) return { granted: true, adShown: false, message: 'already-showing' };
  // Never cover a confirmation / payment / auth dialog.
  if (isAdOverlayHidden()) return { granted: true, adShown: false, message: 'modal-open' };
  if (Date.now() - lastFullscreenAdEndedAt < RESUME_SUPPRESSION_MS) {
    return { granted: true, adShown: false, message: 'recent-ad-suppressed' };
  }


  try {
    const adFree = await isAdFreeUser();
    if (adFree) return { granted: true, adShown: false, message: 'pro-user' };
  } catch {}
  if (isEffectivelyAdFree()) return { granted: true, adShown: false, message: 'ad-free' };

  const decision = placement === 'startup'
    ? engineShouldShowStartupAd({ isAdFree: isAdFreeCached() })
    : engineShouldShowResumeAd({ isAdFree: isAdFreeCached() });
  if (!decision.allow) return { granted: true, adShown: false, message: decision.reason };

  // Make sure native has the latest entitlement flag before it decides.
  await syncEffectiveAdFree();

  try {
    setAnyAdShowing(true);
    // NEVER wait for a load. If the native cache is cold we skip this
    // opportunity entirely — the call also kicks a background loadAd() so the
    // next cold start / resume has an ad ready. Polling here used to keep the
    // user staring at a half-usable screen for up to 8 seconds.
    const res = await AppOpenAd.showAdIfAvailable();
    const shown = !!res?.shown;
    if (shown) {
      engineRecord(placement);
      lastAdShownAt = Date.now();
      sessionAdCount += 1;
      lastFullscreenAdEndedAt = Date.now();

      return { granted: true, adShown: true };
    }
    return { granted: true, adShown: false, message: 'not-available' };
  } catch {
    return { granted: true, adShown: false, message: 'error' };
  } finally {
    setAnyAdShowing(false);
  }

}


/** Cold-start App Open ad. Falls back silently when no ad is cached yet. */
export async function showStartupAppOpenAd(): Promise<AdResult> {
  return showAppOpenAd('startup');
}

/**
 * Resume App Open ad. Only fires when the app was actually away long enough
 * (same quick-switch guard used by the resume interstitial).
 */
export async function showResumeAppOpenAd(): Promise<AdResult> {
  if (lastBackgroundedAt > 0 && Date.now() - lastBackgroundedAt < cfg().resumeMinAwayMs) {
    return { granted: true, adShown: false, message: 'quick-switch-suppressed' };
  }
  return showAppOpenAd('resume');
}

// ─────────────────────────────────────────────────────────────────────────────
// Central startup / resume ad ROUTERS
//
// The Admin Panel stores the ad FORMAT per placement (`placements.startup.adType`
// and `placements.resume.adType`). These routers explicitly dispatch to the
// matching implementation — an App Open placement can never fall through to the
// interstitial implementation (and vice-versa).
//
//   adType 'app_open'     → native AppOpenAdManager
//   adType 'interstitial' → AdMob interstitial
//   adType 'none' / disabled placement → no ad at all
//
// A single in-flight guard (`fullscreenAdInFlight`) makes sure a startup ad and
// a resume ad triggered by near-simultaneous lifecycle callbacks can never
// stack into two fullscreen ads.
// ─────────────────────────────────────────────────────────────────────────────

let fullscreenAdInFlight = false;
let startupAdConsumed = false;
const RESUME_ROUTER_MIN_GAP_MS = 5_000;
let lastResumeAdAttemptAt = 0;

function placementFormat(placement: 'startup' | 'resume'): 'app_open' | 'interstitial' | 'none' {
  try {
    const p = getAdConfig().placements[placement];
    if (!p || !p.enabled) return 'none';
    if (p.adType === 'none') return 'none';
    if (p.adType === 'app_open') return 'app_open';
    return 'interstitial';
  } catch {
    return 'none';
  }
}

/** Format currently configured for the startup ad (admin panel is source of truth). */
export function getStartupAdFormat() { return placementFormat('startup'); }
export function getResumeAdFormat() { return placementFormat('resume'); }

/**
 * Cold-start ad. Routes to the format configured in the Admin Panel.
 * Runs at most once per app session.
 */
export async function showStartupAd(options: StartupAdOptions = {}): Promise<AdResult> {
  if ((isUnauthenticated && !isGuestMode()) || onboardingIncomplete) return { granted: true, adShown: false, message: 'signed-out' };
  if (!isNative()) return { granted: true, adShown: false, message: 'disabled' };
  if (startupAdConsumed) return { granted: true, adShown: false, message: 'startup-already-consumed' };
  if (fullscreenAdInFlight) return { granted: true, adShown: false, message: 'ad-in-flight' };

  const format = placementFormat('startup');
  if (format === 'none') return { granted: true, adShown: false, message: 'startup-none' };

  startupAdConsumed = true;
  fullscreenAdInFlight = true;
  try {
    if (format === 'app_open') {
      // ProcessLifecycleOwner is the sole display owner. Re-applying the policy
      // lets native show a cached cold-start ad even if ON_START happened before
      // the remote Admin config finished hydrating.
      await syncNativeAppOpenAutoShow();
      await preloadAppOpenAd();
      return { granted: true, adShown: false, message: 'native-lifecycle-owned' };
    }
    return await showStartupInterstitialAd(options);
  } finally {
    fullscreenAdInFlight = false;

  }
}

/**
 * Foreground/resume ad. Routes to the configured format and de-duplicates
 * rapid background→foreground lifecycle callbacks.
 */
export async function showResumeAd(): Promise<AdResult> {
  if (!isNative()) return { granted: true, adShown: false, message: 'disabled' };
  if (fullscreenAdInFlight) return { granted: true, adShown: false, message: 'ad-in-flight' };
  if (Date.now() - lastResumeAdAttemptAt < RESUME_ROUTER_MIN_GAP_MS) {
    return { granted: true, adShown: false, message: 'duplicate-resume-callback' };
  }
  lastResumeAdAttemptAt = Date.now();

  const format = placementFormat('resume');
  if (format === 'none') return { granted: true, adShown: false, message: 'resume-none' };
  if (isAdSuppressed()) return { granted: true, adShown: false, message: 'suppressed' };

  fullscreenAdInFlight = true;
  try {
    if (format === 'app_open') {
      await syncNativeAppOpenAutoShow();
      preloadAppOpenAd().catch(() => {});
      return { granted: true, adShown: false, message: 'native-lifecycle-owned' };
    }
    return await showResumeInterstitialAd();
  } finally {
    fullscreenAdInFlight = false;
  }
}

export function isAdReady(): boolean {
  return isFresh(interstitialLoadedAt) || isFresh(rewardedLoadedAt);
}

export function isAdsEnabled(): boolean {
  return canUseAds();
}

export function createAdGate(feature: string) {
  return async (cb: () => void) => {
    await showRewardedAd(feature);
    cb();
  };
}

// ─── Navigation‑based interstitial ───
let navCount = 0;
let lastNavAdShownAt = 0;


/**
 * Call on every route change. The decision engine determines if a navigation
 * interstitial should fire (threshold + cooldown + global rules).
 */
export async function trackNavigationForAd(): Promise<void> {
  if (!canUseAds()) return;
  if (isAnyAdShowing) return;
  if (isStockDetailRoute()) return;

  const decision = engineShouldShowNavAd({ isAdFree: isAdFreeCached() });
  if (!decision.allow) return;

  presentInterstitial('navigation').catch(() => {});
}

// ─── Stock detail page open interstitial (probability-gated) ───
let lastStockDetailAdSymbol: string | null = null;
export async function trackStockDetailOpenForAd(symbol?: string): Promise<void> {
  if (!canUseAds()) return;
  if (isAnyAdShowing) return;
  // Opening a stock reports twice (the tap and the page), so one opening must be decided once.
  if (symbol && lastStockDetailAdSymbol === symbol) return;

  const decision = engineCanShowAd('stock_detail_open', { isAdFree: isAdFreeCached() });
  // A switched-off placement must not use the symbol up, or a later admin change would be missed.
  if (decision.allow || decision.reason === 'probability') lastStockDetailAdSymbol = symbol ?? null;
  if (!decision.allow) return;

  const wait = getAdConfig().placements.stock_detail_open?.delayMs ?? 500;
  setTimeout(() => {
    if (isAnyAdShowing) return;
    // Rules may have changed during the delay; the dice are not rolled a second time.
    if (!engineCanShowAd('stock_detail_open', { isAdFree: isAdFreeCached(), rolled: true }).allow) return;
    presentInterstitial('stock_detail_open').catch(() => {});
  }, wait);
}

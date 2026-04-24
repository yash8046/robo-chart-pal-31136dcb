/**
 * Centralized Ad Manager — AdMob for Capacitor Android.
 * Supports cooldowns, preloading, and premium ad-free checks.
 *
 * NOTE: @capacitor-community/admob does NOT support App Open ads natively.
 * We use a single shared interstitial for both interstitial and app-open triggers
 * to avoid prepare/show conflicts (only one interstitial can be loaded at a time).
 */

import { Capacitor, registerPlugin } from '@capacitor/core';
import { AdMob, AdOptions, RewardAdOptions } from '@capacitor-community/admob';
import { isAdFreeCached } from '@/lib/billingService';

// ============ State ============
let isInitialized = false;
let rewardedAdLoaded = false;
let interstitialAdLoaded = false;

// Cooldown tracking (ms)
// Shorter interstitial cooldown so buy/sell/SIP ads actually surface.
// AdMob policy allows frequent interstitials as long as they don't interrupt mid-action.
const cooldowns = {
  rewarded:      { last: 0, min: 30_000 },   // 30s between rewarded
  interstitial:  { last: 0, min: 20_000 },   // 20s between interstitials
};

// ============ Config ============
// Set to true during development to use Google test ad units
const USE_TEST_ADS = true;

const PRODUCTION_AD_UNITS = {
  interstitial: 'ca-app-pub-8367984144739081/7653194773',
  rewarded:     'ca-app-pub-8367984144739081/5710658769',
};

// Official Google AdMob test ad unit IDs
const TEST_AD_UNITS = {
  interstitial: 'ca-app-pub-3940256099942544/1033173712',
  rewarded:     'ca-app-pub-3940256099942544/5224354917',
};

const AD_UNITS = USE_TEST_ADS ? TEST_AD_UNITS : PRODUCTION_AD_UNITS;

export interface AdResult {
  granted: boolean;
  adShown: boolean;
  message?: string;
}

// ============ Helpers ============
function isNative(): boolean {
  return Capacitor.isNativePlatform();
}

function isCooldownActive(type: keyof typeof cooldowns): boolean {
  return Date.now() - cooldowns[type].last < cooldowns[type].min;
}

function markCooldown(type: keyof typeof cooldowns): void {
  cooldowns[type].last = Date.now();
}

function shouldSuppressAds(): boolean {
  return isAdFreeCached();
}

// ============ INIT ============
export async function initAdMob(): Promise<void> {
  if (!isNative() || isInitialized) return;
  if (shouldSuppressAds()) {
    console.log('Ad-free user — skipping AdMob init');
    return;
  }

  try {
    await AdMob.initialize({
      initializeForTesting: USE_TEST_ADS,
    });
    isInitialized = true;
    console.log('AdMob initialized successfully');
    preloadAds();
  } catch (err: any) {
    console.warn('AdMob init failed:', err?.message);
  }
}

// ============ PRELOAD ============
export function preloadAds(): void {
  if (!isNative() || !isInitialized || shouldSuppressAds()) return;
  loadRewardedAd().catch(() => {});
  loadInterstitialAd().catch(() => {});
}

// ============ INTERSTITIAL (shared for interstitial + app-open triggers) ============
async function loadInterstitialAd(): Promise<void> {
  if (!isNative() || !isInitialized || shouldSuppressAds() || interstitialAdLoaded) return;

  try {
    const options: AdOptions = {
      adId: AD_UNITS.interstitial,
      isTesting: USE_TEST_ADS,
    };
    await AdMob.prepareInterstitial(options);
    interstitialAdLoaded = true;
    console.log('Interstitial ad loaded');
  } catch (err: any) {
    interstitialAdLoaded = false;
    console.warn('Interstitial load failed:', err?.message);
  }
}

export async function showInterstitialAd(): Promise<AdResult> {
  if (!isNative()) return { granted: true, adShown: false };
  if (shouldSuppressAds()) return { granted: true, adShown: false, message: 'ad-free' };
  if (isCooldownActive('interstitial')) return { granted: true, adShown: false, message: 'cooldown' };

  try {
    // If not ready, try loading & wait briefly so user-triggered ads actually fire
    if (!interstitialAdLoaded) {
      await loadInterstitialAd().catch(() => {});
      // brief poll: up to 3s for ad to load
      const start = Date.now();
      while (!interstitialAdLoaded && Date.now() - start < 3000) {
        await new Promise(r => setTimeout(r, 200));
      }
      if (!interstitialAdLoaded) {
        return { granted: true, adShown: false, message: 'not-ready' };
      }
    }

    await AdMob.showInterstitial();
    interstitialAdLoaded = false;
    markCooldown('interstitial');
    // Preload next one after a short delay
    setTimeout(() => loadInterstitialAd().catch(() => {}), 2000);
    return { granted: true, adShown: true };
  } catch (err: any) {
    console.warn('Interstitial show failed:', err?.message);
    interstitialAdLoaded = false;
    loadInterstitialAd().catch(() => {});
    return { granted: true, adShown: false };
  }
}

// ============ REWARDED ============
async function loadRewardedAd(): Promise<void> {
  if (!isNative() || !isInitialized || shouldSuppressAds() || rewardedAdLoaded) return;

  try {
    const options: RewardAdOptions = {
      adId: AD_UNITS.rewarded,
      isTesting: USE_TEST_ADS,
    };
    await AdMob.prepareRewardVideoAd(options);
    rewardedAdLoaded = true;
    console.log('Rewarded ad loaded');
  } catch (err: any) {
    rewardedAdLoaded = false;
    console.warn('Rewarded load failed:', err?.message);
  }
}

export async function showRewardedAd(feature = 'Feature'): Promise<AdResult> {
  if (!isNative()) return { granted: true, adShown: false };
  if (shouldSuppressAds()) return { granted: true, adShown: false, message: 'ad-free' };
  if (isCooldownActive('rewarded')) return { granted: true, adShown: false, message: 'cooldown' };

  try {
    if (!rewardedAdLoaded) {
      loadRewardedAd().catch(() => {});
      return { granted: true, adShown: false, message: 'not-ready' };
    }

    await AdMob.showRewardVideoAd();
    rewardedAdLoaded = false;
    markCooldown('rewarded');
    setTimeout(() => loadRewardedAd().catch(() => {}), 2000);
    return { granted: true, adShown: true };
  } catch (err: any) {
    console.warn('Rewarded show failed:', err?.message);
    rewardedAdLoaded = false;
    loadRewardedAd().catch(() => {});
    return { granted: true, adShown: false };
  }
}

// ============ APP OPEN (native App Open Ad via custom plugin) ============
interface AppOpenAdPlugin {
  preloadAd(): Promise<{ loaded: boolean }>;
  showAdIfAvailable(): Promise<{ shown: boolean }>;
}

const AppOpenAdNative = registerPlugin<AppOpenAdPlugin>('AppOpenAd');

export async function showAppOpenAd(): Promise<AdResult> {
  if (!isNative()) return { granted: true, adShown: false };
  if (shouldSuppressAds()) return { granted: true, adShown: false, message: 'ad-free' };

  try {
    await AppOpenAdNative.showAdIfAvailable();
    return { granted: true, adShown: true };
  } catch (err: any) {
    console.warn('App Open Ad show failed:', err?.message);
  }
  // Fallback to interstitial if native plugin unavailable
  return showInterstitialAd();
}

/** Preload the native App Open Ad for next use */
export async function preloadAppOpenAd(): Promise<void> {
  if (!isNative() || shouldSuppressAds()) return;
  try {
    await AppOpenAdNative.preloadAd();
  } catch {}
}

// ============ SMART SHOW (post-action) ============
export async function showAdAfterAction(delayMs = 2500): Promise<AdResult> {
  if (!isNative() || shouldSuppressAds()) return { granted: true, adShown: false };
  await new Promise(r => setTimeout(r, delayMs));
  return showInterstitialAd();
}

// ============ STATUS ============
export function isAdReady(): boolean {
  return rewardedAdLoaded;
}

export function isAdsEnabled(): boolean {
  return isNative() && isInitialized && !shouldSuppressAds();
}

// ============ GATE (legacy compat) ============
export function createAdGate(feature: string) {
  return async (cb: () => void) => {
    await showRewardedAd(feature);
    cb();
  };
}

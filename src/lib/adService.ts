/**
 * Centralized Ad Manager — AdMob with AppLovin mediation/fallback.
 * Supports cooldowns, preloading, and premium ad-free checks.
 */

import { Capacitor } from '@capacitor/core';
import { AdMob } from '@capacitor-community/admob';
import { isAdFreeCached } from '@/lib/billingService';

// ============ State ============
let isInitialized = false;
let rewardedAdLoaded = false;
let interstitialAdLoaded = false;
let appOpenAdLoaded = false;

// Cooldown tracking (ms)
const cooldowns = {
  rewarded: { last: 0, min: 30_000 },        // 30s between rewarded
  interstitial: { last: 0, min: 60_000 },     // 60s between interstitials
  appOpen: { last: 0, min: 60_000 },          // 60s between app-open
};

// ============ Config ============
// Set to true during development to use Google test ad units
const USE_TEST_ADS = true;

const PRODUCTION_AD_UNITS = {
  interstitial: 'ca-app-pub-8367984144739081/7653194773',
  rewarded: 'ca-app-pub-8367984144739081/5710658769',
  appOpen: 'ca-app-pub-8367984144739081/6340113106',
};

// Official Google AdMob test ad unit IDs
const TEST_AD_UNITS = {
  interstitial: 'ca-app-pub-3940256099942544/1033173712',
  rewarded: 'ca-app-pub-3940256099942544/5224354917',
  appOpen: 'ca-app-pub-3940256099942544/9257395921',
};

const AD_UNITS = USE_TEST_ADS ? TEST_AD_UNITS : PRODUCTION_AD_UNITS;

export interface AdResult {
  granted: boolean;
  adShown: boolean;
  message?: string;
}

// ============ Helpers ============
function isNative() {
  return Capacitor.isNativePlatform();
}

function isCooldownActive(type: keyof typeof cooldowns): boolean {
  return Date.now() - cooldowns[type].last < cooldowns[type].min;
}

function markCooldown(type: keyof typeof cooldowns) {
  cooldowns[type].last = Date.now();
}

/** Check if ads should be suppressed (premium user). */
function shouldSuppressAds(): boolean {
  return isAdFreeCached();
}

// ============ INIT ============
export async function initAdMob(): Promise<void> {
  if (!isNative() || isInitialized) return;

  // Don't initialize ads at all for premium users
  if (shouldSuppressAds()) {
    console.log('Ad-free user — skipping AdMob init');
    return;
  }

  try {
    await AdMob.initialize({
      initializeForTesting: USE_TEST_ADS,
    });
    isInitialized = true;

    // Preload all ad types in background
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
  loadAppOpenAd().catch(() => {});
}

// ============ INTERSTITIAL ============
async function loadInterstitialAd(): Promise<void> {
  if (!isNative() || shouldSuppressAds()) return;

  try {
    await AdMob.prepareInterstitial({
      adId: AD_UNITS.interstitial,
      isTesting: USE_TEST_ADS,
    });
    interstitialAdLoaded = true;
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
    if (!interstitialAdLoaded) {
      loadInterstitialAd().catch(() => {});
      return { granted: true, adShown: false };
    }

    await AdMob.showInterstitial();
    interstitialAdLoaded = false;
    markCooldown('interstitial');
    loadInterstitialAd().catch(() => {}); // preload next

    return { granted: true, adShown: true };
  } catch (err: any) {
    console.warn('Interstitial show failed:', err?.message);
    loadInterstitialAd().catch(() => {});
    return { granted: true, adShown: false };
  }
}

// ============ REWARDED ============
async function loadRewardedAd(): Promise<void> {
  if (!isNative() || shouldSuppressAds()) return;

  try {
    await AdMob.prepareRewardVideoAd({
      adId: AD_UNITS.rewarded,
      isTesting: USE_TEST_ADS,
    });
    rewardedAdLoaded = true;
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
      return { granted: true, adShown: false };
    }

    await AdMob.showRewardVideoAd();
    rewardedAdLoaded = false;
    markCooldown('rewarded');
    loadRewardedAd().catch(() => {}); // preload next

    return { granted: true, adShown: true };
  } catch (err: any) {
    console.warn('Rewarded show failed:', err?.message);
    loadRewardedAd().catch(() => {});
    return { granted: true, adShown: false };
  }
}

// ============ APP OPEN ============
async function loadAppOpenAd(): Promise<void> {
  if (!isNative() || shouldSuppressAds()) return;

  try {
    await AdMob.prepareInterstitial({
      adId: AD_UNITS.appOpen,
      isTesting: USE_TEST_ADS,
    });
    appOpenAdLoaded = true;
  } catch (err: any) {
    appOpenAdLoaded = false;
    console.warn('App open load failed:', err?.message);
  }
}

export async function showAppOpenAd(): Promise<AdResult> {
  if (!isNative()) return { granted: true, adShown: false };
  if (shouldSuppressAds()) return { granted: true, adShown: false, message: 'ad-free' };
  if (isCooldownActive('appOpen')) return { granted: true, adShown: false, message: 'cooldown' };

  try {
    if (!appOpenAdLoaded) {
      loadAppOpenAd().catch(() => {});
      return { granted: true, adShown: false };
    }

    await AdMob.showInterstitial();
    appOpenAdLoaded = false;
    markCooldown('appOpen');
    loadAppOpenAd().catch(() => {}); // preload next

    return { granted: true, adShown: true };
  } catch (err: any) {
    console.warn('App open show failed:', err?.message);
    loadAppOpenAd().catch(() => {});
    return { granted: true, adShown: false };
  }
}

// ============ SMART SHOW (post-action) ============

/**
 * Show an ad after a non-core action completes (trade, SIP, backtest, etc).
 * Adds a short delay for smooth UX, then shows interstitial if available.
 * Never blocks — always resolves.
 */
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
    cb(); // NEVER block user
  };
}

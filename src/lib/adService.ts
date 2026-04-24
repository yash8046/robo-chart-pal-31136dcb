/**
 * Centralized Ad Manager — AdMob for Capacitor Android.
 * Uses Rewarded Interstitial ads for all interstitial slots (buy/sell/SIP/app-open fallback).
 * Native App Open Ad is handled separately via custom plugin.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  AdMob,
  AdMobRewardItem,
  RewardAdPluginEvents,
  RewardAdOptions,
} from '@capacitor-community/admob';
import { isAdFreeCached } from '@/lib/billingService';

// ============ State ============
let isInitialized = false;
let rewardedAdLoaded = false;
let rewardedInterstitialLoaded = false;

// Global guard — true while ANY full-screen ad is on screen. Prevents
// app-resume / lifecycle events from triggering a second ad mid-display.
let isAnyAdShowing = false;

// Cooldown tracking (ms) — only app-open resume needs cooldown to avoid loops.
const cooldowns = {
  rewarded:    { last: 0, min: 30_000 }, // 30s between rewarded
  appOpen:     { last: 0, min: 30_000 }, // 30s between resume-triggered app-open ads
};

// ============ Config ============
const USE_TEST_ADS = true;

const PRODUCTION_AD_UNITS = {
  rewardedInterstitial: 'ca-app-pub-8367984144739081/7653194773',
  rewarded:             'ca-app-pub-8367984144739081/5710658769',
};

// Official Google AdMob test ad unit IDs
const TEST_AD_UNITS = {
  rewardedInterstitial: 'ca-app-pub-3940256099942544/5354046379', // rewarded interstitial
  rewarded:             'ca-app-pub-3940256099942544/5224354917',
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

    // Listen for rewarded events to clear loaded flag + global ad-showing guard
    AdMob.addListener(RewardAdPluginEvents.Dismissed, () => {
      rewardedAdLoaded = false;
      rewardedInterstitialLoaded = false;
      isAnyAdShowing = false;
      // Preload next
      setTimeout(() => {
        loadRewardedAd().catch(() => {});
        loadRewardedInterstitialAd().catch(() => {});
      }, 1500);
    });
    AdMob.addListener(RewardAdPluginEvents.FailedToShow, () => {
      isAnyAdShowing = false;
    });
    AdMob.addListener(RewardAdPluginEvents.Showed, () => {
      isAnyAdShowing = true;
    });

    preloadAds();
  } catch (err: any) {
    console.warn('AdMob init failed:', err?.message);
  }
}

// ============ PRELOAD ============
export function preloadAds(): void {
  if (!isNative() || !isInitialized || shouldSuppressAds()) return;
  loadRewardedAd().catch(() => {});
  loadRewardedInterstitialAd().catch(() => {});
}

// ============ REWARDED INTERSTITIAL (used for ALL interstitial slots) ============
async function loadRewardedInterstitialAd(): Promise<void> {
  if (!isNative() || !isInitialized || shouldSuppressAds() || rewardedInterstitialLoaded) return;

  try {
    const options: RewardAdOptions = {
      adId: AD_UNITS.rewardedInterstitial,
      isTesting: USE_TEST_ADS,
    };
    await AdMob.prepareRewardVideoAd(options);
    rewardedInterstitialLoaded = true;
    console.log('Rewarded interstitial loaded');
  } catch (err: any) {
    rewardedInterstitialLoaded = false;
    console.warn('Rewarded interstitial load failed:', err?.message);
  }
}

/**
 * Show a rewarded interstitial. Used for buy/sell/SIP and app-open fallback.
 * No cooldown — fires on every action.
 */
export async function showInterstitialAd(): Promise<AdResult> {
  if (!isNative()) return { granted: true, adShown: false };
  if (shouldSuppressAds()) return { granted: true, adShown: false, message: 'ad-free' };
  if (isAnyAdShowing) return { granted: true, adShown: false, message: 'already-showing' };

  try {
    if (!rewardedInterstitialLoaded) {
      await loadRewardedInterstitialAd().catch(() => {});
      const start = Date.now();
      while (!rewardedInterstitialLoaded && Date.now() - start < 3000) {
        await new Promise(r => setTimeout(r, 200));
      }
      if (!rewardedInterstitialLoaded) {
        return { granted: true, adShown: false, message: 'not-ready' };
      }
    }

    isAnyAdShowing = true;
    await AdMob.showRewardVideoAd();
    rewardedInterstitialLoaded = false;
    // Preload next via Dismissed listener
    return { granted: true, adShown: true };
  } catch (err: any) {
    console.warn('Rewarded interstitial show failed:', err?.message);
    rewardedInterstitialLoaded = false;
    isAnyAdShowing = false;
    loadRewardedInterstitialAd().catch(() => {});
    return { granted: true, adShown: false };
  }
}

// ============ REWARDED (gated unlocks) ============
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
  if (isAnyAdShowing) return { granted: true, adShown: false, message: 'already-showing' };

  try {
    if (!rewardedAdLoaded) {
      loadRewardedAd().catch(() => {});
      return { granted: true, adShown: false, message: 'not-ready' };
    }

    isAnyAdShowing = true;
    await AdMob.showRewardVideoAd();
    rewardedAdLoaded = false;
    markCooldown('rewarded');
    return { granted: true, adShown: true };
  } catch (err: any) {
    console.warn('Rewarded show failed:', err?.message);
    rewardedAdLoaded = false;
    isAnyAdShowing = false;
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

/**
 * Show app-open ad. Has its own 30s cooldown to prevent loops on app resume
 * (e.g., when an interstitial closes and triggers `appStateChange` → isActive).
 */
export async function showAppOpenAd(): Promise<AdResult> {
  if (!isNative()) return { granted: true, adShown: false };
  if (shouldSuppressAds()) return { granted: true, adShown: false, message: 'ad-free' };
  if (isAnyAdShowing) return { granted: true, adShown: false, message: 'already-showing' };
  if (isCooldownActive('appOpen')) return { granted: true, adShown: false, message: 'cooldown' };

  markCooldown('appOpen');

  try {
    const result = await AppOpenAdNative.showAdIfAvailable();
    if (result?.shown) {
      isAnyAdShowing = true;
      // Native side handles dismissal — clear guard after a safe window
      setTimeout(() => { isAnyAdShowing = false; }, 30_000);
      return { granted: true, adShown: true };
    }
  } catch (err: any) {
    console.warn('App Open Ad show failed:', err?.message);
  }
  // Fallback to rewarded interstitial if native app open ad isn't ready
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
export async function showAdAfterAction(delayMs = 800): Promise<AdResult> {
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

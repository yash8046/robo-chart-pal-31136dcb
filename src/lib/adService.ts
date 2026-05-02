import { Capacitor } from '@capacitor/core';
import {
  AdMob,
  AdOptions,
  InterstitialAdPluginEvents,
  RewardAdOptions,
  RewardAdPluginEvents,
} from '@capacitor-community/admob';
import { isAdFreeCached } from '@/lib/billingService';

export interface AdResult {
  granted: boolean;
  adShown: boolean;
  message?: string;
}

let isInitialized = false;
let listenersRegistered = false;
let interstitialLoaded = false;
let rewardedAdLoaded = false;
let isAnyAdShowing = false;
let lastFullscreenAdEndedAt = 0;
let adSuppressedUntil = 0;

/** Suppress all interstitial/startup/resume ads for a duration (e.g. after login). */
export function suppressAdsFor(ms: number) {
  adSuppressedUntil = Date.now() + ms;
}

function isAdSuppressed(): boolean {
  return Date.now() < adSuppressedUntil;
}

const USE_TEST_ADS = false; // Production ads enabled for live release
const STARTUP_DELAY_MS = 5500;
const RESUME_SUPPRESSION_MS = 3000;

const PRODUCTION_AD_UNITS = {
  interstitial: 'ca-app-pub-8367984144739081/7653194773',
  rewarded: 'ca-app-pub-8367984144739081/5710658769',
};

const TEST_AD_UNITS = {
  interstitial: 'ca-app-pub-3940256099942544/1033173712',
  rewarded: 'ca-app-pub-3940256099942544/5224354917',
};

const AD_UNITS = USE_TEST_ADS ? TEST_AD_UNITS : PRODUCTION_AD_UNITS;

function isNative(): boolean {
  return Capacitor.isNativePlatform();
}

function shouldSuppressAds(): boolean {
  return isAdFreeCached();
}

function canUseAds(): boolean {
  return isNative() && isInitialized && !shouldSuppressAds();
}

function onFullscreenAdClosed() {
  isAnyAdShowing = false;
  lastFullscreenAdEndedAt = Date.now();
}

async function waitFor(predicate: () => boolean, timeoutMs: number, intervalMs = 150): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return predicate();
}

function registerListeners() {
  if (listenersRegistered) return;
  listenersRegistered = true;

  AdMob.addListener(InterstitialAdPluginEvents.Loaded, () => {
    interstitialLoaded = true;
  });
  AdMob.addListener(InterstitialAdPluginEvents.Showed, () => {
    isAnyAdShowing = true;
  });
  AdMob.addListener(InterstitialAdPluginEvents.Dismissed, () => {
    interstitialLoaded = false;
    onFullscreenAdClosed();
    setTimeout(() => loadInterstitialAd().catch(() => {}), 1200);
  });
  AdMob.addListener(InterstitialAdPluginEvents.FailedToShow, () => {
    interstitialLoaded = false;
    onFullscreenAdClosed();
    setTimeout(() => loadInterstitialAd().catch(() => {}), 1200);
  });
  AdMob.addListener(InterstitialAdPluginEvents.FailedToLoad, () => {
    interstitialLoaded = false;
  });

  AdMob.addListener(RewardAdPluginEvents.Loaded, () => {
    rewardedAdLoaded = true;
  });
  AdMob.addListener(RewardAdPluginEvents.Showed, () => {
    isAnyAdShowing = true;
  });
  AdMob.addListener(RewardAdPluginEvents.Dismissed, () => {
    rewardedAdLoaded = false;
    onFullscreenAdClosed();
    setTimeout(() => loadRewardedAd().catch(() => {}), 1200);
  });
  AdMob.addListener(RewardAdPluginEvents.FailedToShow, () => {
    rewardedAdLoaded = false;
    onFullscreenAdClosed();
    setTimeout(() => loadRewardedAd().catch(() => {}), 1200);
  });
  AdMob.addListener(RewardAdPluginEvents.FailedToLoad, () => {
    rewardedAdLoaded = false;
  });
}

export async function initAdMob(): Promise<void> {
  if (!isNative() || isInitialized) return;
  if (shouldSuppressAds()) return;

  try {
    await AdMob.initialize({ initializeForTesting: USE_TEST_ADS });
    isInitialized = true;
    registerListeners();
    preloadAds();
  } catch (err: any) {
    console.warn('AdMob init failed:', err?.message);
  }
}

export function preloadAds(): void {
  if (!canUseAds()) return;
  loadInterstitialAd().catch(() => {});
  loadRewardedAd().catch(() => {});
}

async function loadInterstitialAd(): Promise<void> {
  if (!canUseAds() || interstitialLoaded) return;

  try {
    const options: AdOptions = {
      adId: AD_UNITS.interstitial,
      isTesting: USE_TEST_ADS,
    };
    await AdMob.prepareInterstitial(options);
    interstitialLoaded = true;
  } catch (err: any) {
    interstitialLoaded = false;
    console.warn('Interstitial load failed:', err?.message);
  }
}

async function loadRewardedAd(): Promise<void> {
  if (!canUseAds() || rewardedAdLoaded) return;

  try {
    const options: RewardAdOptions = {
      adId: AD_UNITS.rewarded,
      isTesting: USE_TEST_ADS,
    };
    await AdMob.prepareRewardVideoAd(options);
    rewardedAdLoaded = true;
  } catch (err: any) {
    rewardedAdLoaded = false;
    console.warn('Rewarded ad load failed:', err?.message);
  }
}

export async function showInterstitialAd(): Promise<AdResult> {
  if (!canUseAds()) return { granted: true, adShown: false, message: 'disabled' };
  if (isAnyAdShowing) return { granted: true, adShown: false, message: 'already-showing' };
  if (isAdSuppressed()) return { granted: true, adShown: false, message: 'suppressed' };

  try {
    if (!interstitialLoaded) {
      await loadInterstitialAd().catch(() => {});
      const ready = await waitFor(() => interstitialLoaded, 5000);
      if (!ready) return { granted: true, adShown: false, message: 'not-ready' };
    }

    isAnyAdShowing = true;
    await AdMob.showInterstitial();
    interstitialLoaded = false;
    return { granted: true, adShown: true };
  } catch (err: any) {
    interstitialLoaded = false;
    onFullscreenAdClosed();
    console.warn('Interstitial show failed:', err?.message);
    loadInterstitialAd().catch(() => {});
    return { granted: true, adShown: false };
  }
}

export async function showRewardedAd(_feature = 'Feature'): Promise<AdResult> {
  if (!canUseAds()) return { granted: true, adShown: false, message: 'disabled' };
  if (isAnyAdShowing) return { granted: true, adShown: false, message: 'already-showing' };

  try {
    if (!rewardedAdLoaded) {
      await loadRewardedAd().catch(() => {});
      const ready = await waitFor(() => rewardedAdLoaded, 3500);
      if (!ready) return { granted: true, adShown: false, message: 'not-ready' };
    }

    isAnyAdShowing = true;
    await AdMob.showRewardVideoAd();
    rewardedAdLoaded = false;
    return { granted: true, adShown: true };
  } catch (err: any) {
    rewardedAdLoaded = false;
    onFullscreenAdClosed();
    console.warn('Rewarded ad show failed:', err?.message);
    loadRewardedAd().catch(() => {});
    return { granted: true, adShown: false };
  }
}

export async function showAdAfterAction(delayMs = 1000): Promise<AdResult> {
  if (!canUseAds()) return { granted: true, adShown: false, message: 'disabled' };
  await new Promise((resolve) => setTimeout(resolve, delayMs));
  return showInterstitialAd();
}

export async function showAdBeforeAction(): Promise<AdResult> {
  return showInterstitialAd();
}

export async function showRewardedInterstitialAfterExecution(delayMs = 5000): Promise<AdResult> {
  return showAdAfterAction(delayMs);
}

export async function showTradeAdBeforeExecution(): Promise<AdResult> {
  return showInterstitialAd();
}

export async function showStartupInterstitialAd(): Promise<AdResult> {
  if (!canUseAds()) return { granted: true, adShown: false, message: 'disabled' };
  await new Promise((resolve) => setTimeout(resolve, STARTUP_DELAY_MS));
  if (isAnyAdShowing) return { granted: true, adShown: false, message: 'already-showing' };
  return showInterstitialAd();
}

export async function showResumeInterstitialAd(): Promise<AdResult> {
  if (!canUseAds()) return { granted: true, adShown: false, message: 'disabled' };
  if (isAnyAdShowing) return { granted: true, adShown: false, message: 'already-showing' };
  if (Date.now() - lastFullscreenAdEndedAt < RESUME_SUPPRESSION_MS) {
    return { granted: true, adShown: false, message: 'resume-suppressed' };
  }
  return showInterstitialAd();
}

export function isAdReady(): boolean {
  return interstitialLoaded || rewardedAdLoaded;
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

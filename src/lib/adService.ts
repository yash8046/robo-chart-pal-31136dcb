import { Capacitor } from '@capacitor/core';
import {
  AdMob,
  InterstitialAdPluginEvents,
  RewardAdPluginEvents,
  RewardAdOptions,
  RewardInterstitialAdPluginEvents,
} from '@capacitor-community/admob';
import { isAdFreeCached } from '@/lib/billingService';

export interface AdResult {
  granted: boolean;
  adShown: boolean;
  message?: string;
}

let isInitialized = false;
let rewardedAdLoaded = false;
let interstitialAdLoaded = false;
let isAnyAdShowing = false;
let lastStartupInterstitialAt = 0;
let lastResumeInterstitialAt = 0;

const USE_TEST_ADS = true;
const STARTUP_DELAY_MS = 5500;
const RESUME_COOLDOWN_MS = 30_000;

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

function isInitializedAndAllowed(): boolean {
  return isNative() && isInitialized && !shouldSuppressAds();
}

function markAdShowing(showing: boolean) {
  isAnyAdShowing = showing;
}

async function waitFor(predicate: () => boolean, timeoutMs: number, intervalMs = 150): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return predicate();
}

function registerListenersOnce() {
  AdMob.addListener(InterstitialAdPluginEvents.Loaded, () => {
    interstitialAdLoaded = true;
  });
  AdMob.addListener(InterstitialAdPluginEvents.Showed, () => {
    markAdShowing(true);
  });
  AdMob.addListener(InterstitialAdPluginEvents.Dismissed, () => {
    interstitialAdLoaded = false;
    markAdShowing(false);
    setTimeout(() => loadInterstitialAd().catch(() => {}), 1200);
  });
  AdMob.addListener(InterstitialAdPluginEvents.FailedToShow, () => {
    interstitialAdLoaded = false;
    markAdShowing(false);
    setTimeout(() => loadInterstitialAd().catch(() => {}), 1200);
  });
  AdMob.addListener(InterstitialAdPluginEvents.FailedToLoad, () => {
    interstitialAdLoaded = false;
  });

  AdMob.addListener(RewardAdPluginEvents.Loaded, () => {
    rewardedAdLoaded = true;
  });
  AdMob.addListener(RewardAdPluginEvents.Showed, () => {
    markAdShowing(true);
  });
  AdMob.addListener(RewardAdPluginEvents.Dismissed, () => {
    rewardedAdLoaded = false;
    markAdShowing(false);
    setTimeout(() => loadRewardedAd().catch(() => {}), 1200);
  });
  AdMob.addListener(RewardAdPluginEvents.FailedToShow, () => {
    rewardedAdLoaded = false;
    markAdShowing(false);
    setTimeout(() => loadRewardedAd().catch(() => {}), 1200);
  });
  AdMob.addListener(RewardAdPluginEvents.FailedToLoad, () => {
    rewardedAdLoaded = false;
  });

  // Some plugin builds emit reward-interstitial lifecycle events even when using interstitial APIs.
  AdMob.addListener(RewardInterstitialAdPluginEvents.Showed, () => {
    markAdShowing(true);
  });
  AdMob.addListener(RewardInterstitialAdPluginEvents.Dismissed, () => {
    markAdShowing(false);
  });
  AdMob.addListener(RewardInterstitialAdPluginEvents.FailedToShow, () => {
    markAdShowing(false);
  });
}

export async function initAdMob(): Promise<void> {
  if (!isNative() || isInitialized) return;
  if (shouldSuppressAds()) return;

  try {
    await AdMob.initialize({
      initializeForTesting: USE_TEST_ADS,
    });
    isInitialized = true;
    registerListenersOnce();
    preloadAds();
  } catch (err: any) {
    console.warn('AdMob init failed:', err?.message);
  }
}

export function preloadAds(): void {
  if (!isInitializedAndAllowed()) return;
  loadInterstitialAd().catch(() => {});
  loadRewardedAd().catch(() => {});
}

async function loadInterstitialAd(): Promise<void> {
  if (!isInitializedAndAllowed() || interstitialAdLoaded) return;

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

async function loadRewardedAd(): Promise<void> {
  if (!isInitializedAndAllowed() || rewardedAdLoaded) return;

  try {
    const options: RewardAdOptions = {
      adId: AD_UNITS.rewarded,
      isTesting: USE_TEST_ADS,
    };
    await AdMob.prepareRewardVideoAd(options);
    rewardedAdLoaded = true;
  } catch (err: any) {
    rewardedAdLoaded = false;
    console.warn('Rewarded load failed:', err?.message);
  }
}

export async function showInterstitialAd(): Promise<AdResult> {
  if (!isInitializedAndAllowed()) return { granted: true, adShown: false, message: 'disabled' };
  if (isAnyAdShowing) return { granted: true, adShown: false, message: 'already-showing' };

  try {
    if (!interstitialAdLoaded) {
      await loadInterstitialAd().catch(() => {});
      const ready = await waitFor(() => interstitialAdLoaded, 3500);
      if (!ready) return { granted: true, adShown: false, message: 'not-ready' };
    }

    markAdShowing(true);
    await AdMob.showInterstitial();
    interstitialAdLoaded = false;
    return { granted: true, adShown: true };
  } catch (err: any) {
    markAdShowing(false);
    interstitialAdLoaded = false;
    console.warn('Interstitial show failed:', err?.message);
    loadInterstitialAd().catch(() => {});
    return { granted: true, adShown: false };
  }
}

export async function showRewardedAd(_feature = 'Feature'): Promise<AdResult> {
  if (!isInitializedAndAllowed()) return { granted: true, adShown: false, message: 'disabled' };
  if (isAnyAdShowing) return { granted: true, adShown: false, message: 'already-showing' };

  try {
    if (!rewardedAdLoaded) {
      await loadRewardedAd().catch(() => {});
      const ready = await waitFor(() => rewardedAdLoaded, 3500);
      if (!ready) return { granted: true, adShown: false, message: 'not-ready' };
    }

    markAdShowing(true);
    await AdMob.showRewardVideoAd();
    rewardedAdLoaded = false;
    return { granted: true, adShown: true };
  } catch (err: any) {
    markAdShowing(false);
    rewardedAdLoaded = false;
    console.warn('Rewarded show failed:', err?.message);
    loadRewardedAd().catch(() => {});
    return { granted: true, adShown: false };
  }
}

export async function showAdAfterAction(delayMs = 800): Promise<AdResult> {
  if (!isInitializedAndAllowed()) return { granted: true, adShown: false, message: 'disabled' };
  await new Promise((resolve) => setTimeout(resolve, delayMs));
  return showInterstitialAd();
}

export async function showStartupInterstitialAd(): Promise<AdResult> {
  if (!isInitializedAndAllowed()) return { granted: true, adShown: false, message: 'disabled' };
  const now = Date.now();
  if (now - lastStartupInterstitialAt < STARTUP_DELAY_MS) {
    return { granted: true, adShown: false, message: 'startup-cooldown' };
  }
  lastStartupInterstitialAt = now;
  await new Promise((resolve) => setTimeout(resolve, STARTUP_DELAY_MS));
  if (isAnyAdShowing) return { granted: true, adShown: false, message: 'already-showing' };
  return showInterstitialAd();
}

export async function showResumeInterstitialAd(): Promise<AdResult> {
  if (!isInitializedAndAllowed()) return { granted: true, adShown: false, message: 'disabled' };
  const now = Date.now();
  if (now - lastResumeInterstitialAt < RESUME_COOLDOWN_MS) {
    return { granted: true, adShown: false, message: 'resume-cooldown' };
  }
  if (isAnyAdShowing) return { granted: true, adShown: false, message: 'already-showing' };
  lastResumeInterstitialAt = now;
  return showInterstitialAd();
}

export function isAdReady(): boolean {
  return rewardedAdLoaded || interstitialAdLoaded;
}

export function isAdsEnabled(): boolean {
  return isInitializedAndAllowed();
}

export function createAdGate(feature: string) {
  return async (cb: () => void) => {
    await showRewardedAd(feature);
    cb();
  };
}

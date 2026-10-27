import { beforeEach, describe, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({
  listeners: new Map<string, () => void>(), premium: false,
  prepareReward: vi.fn().mockResolvedValue({}), prepareInterstitial: vi.fn().mockResolvedValue({}),
  showReward: vi.fn().mockResolvedValue({}), showInterstitial: vi.fn().mockResolvedValue({}),
}));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' }, registerPlugin: () => ({ setAdFree: vi.fn().mockResolvedValue({}), setAutoShow: vi.fn().mockResolvedValue({}), setSignedIn: vi.fn().mockResolvedValue({}), setSuppressed: vi.fn().mockResolvedValue({}) }) }));
vi.mock('@capacitor-community/admob', () => ({
  AdMob: { initialize: vi.fn(), addListener: (event: string, fn: () => void) => mock.listeners.set(event, fn), prepareRewardVideoAd: mock.prepareReward, prepareInterstitial: mock.prepareInterstitial, showRewardVideoAd: mock.showReward, showInterstitial: mock.showInterstitial },
  InterstitialAdPluginEvents: { Loaded: 'iLoaded', Showed: 'iShowed', Dismissed: 'iDismissed', FailedToShow: 'iFailedShow', FailedToLoad: 'iFailedLoad' },
  RewardAdPluginEvents: { Loaded: 'rLoaded', Showed: 'rShowed', Dismissed: 'rDismissed', FailedToShow: 'rFailedShow', FailedToLoad: 'rFailedLoad' },
}));
vi.mock('@/lib/billingService', () => ({ isAdFreeCached: () => mock.premium, isAdFreeUser: async () => mock.premium }));
vi.mock('@/lib/featureFlags', () => ({ isFeatureEnabled: () => false }));
vi.mock('@/lib/guestMode', () => ({ isGuestMode: () => false }));
vi.mock('@/lib/nativeAdOverlayVisibility', () => ({ isAdOverlayHidden: () => false, subscribeAdOverlayHidden: () => () => {} }));
vi.mock('@/lib/nativeAdService', () => ({ waitForAdsSdkReady: async () => {} }));
vi.mock('@/lib/adLifecycle', () => ({ setAdAuthState: vi.fn(), beginFullscreenAd: vi.fn(), endFullscreenAd: vi.fn() }));
vi.mock('@/lib/postAdPromo', () => ({ maybeShowPostAdPromo: vi.fn() }));
vi.mock('@/config/adSystem', () => ({ useAdSystem: { subscribe: vi.fn() }, getAdConfig: () => ({ flags: { adsEnabled: true, rewardedAdsEnabled: true }, global: { simulationMode: false }, placements: {} }) }));
vi.mock('@/services/adDecisionEngine', () => ({ canShowAd: () => ({ allow: true }), recordImpression: vi.fn(), shouldShowNavigationAd: vi.fn(), shouldShowStartupAd: vi.fn(), shouldShowResumeAd: vi.fn(), resetAdEngineStats: vi.fn() }));

beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); mock.listeners.clear(); mock.premium = false; });
describe('ad request economy', () => {
  it('initialization and account refresh make zero speculative fullscreen requests', async () => {
    const ads = await import('@/lib/adService');
    await ads.initAdMob(); await ads.refreshAdsForCurrentUser(); ads.preloadAds();
    expect(mock.prepareReward).toHaveBeenCalledTimes(0);
    expect(mock.prepareInterstitial).toHaveBeenCalledTimes(0);
  });
  it('paid users load rewarded ads only on opt-in and dismissal does not refill', async () => {
    mock.premium = true;
    const ads = await import('@/lib/adService');
    await ads.initAdMob(); ads.setAuthenticatedForAds(true);
    expect((await ads.showRewardedAd('Earn Credits')).adShown).toBe(true);
    mock.listeners.get('rDismissed')?.();
    await new Promise(resolve => setTimeout(resolve, 1250));
    expect(mock.prepareReward).toHaveBeenCalledTimes(1);
    expect(mock.prepareInterstitial).toHaveBeenCalledTimes(0);
  });
  it('concurrent allowed interstitial requests share one preparation', async () => {
    const ads = await import('@/lib/adService');
    await ads.initAdMob(); ads.setAuthenticatedForAds(true);
    await Promise.all([ads.showInterstitialAd(), ads.showInterstitialAd()]);
    expect(mock.prepareInterstitial).toHaveBeenCalledTimes(1);
  });
});
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({
  listeners: new Map<string, () => void>(), premium: false, initialize: vi.fn(),
  prepareReward: vi.fn().mockResolvedValue({}), prepareInterstitial: vi.fn().mockResolvedValue({}),
  showReward: vi.fn().mockResolvedValue({}), showInterstitial: vi.fn().mockResolvedValue({}),
  setAdFree: vi.fn().mockResolvedValue({}), setSuppressed: vi.fn().mockResolvedValue({}), canShow: vi.fn(() => ({ allow: true } as { allow: boolean; reason?: string })),
  overlay: false, placements: {} as Record<string, unknown>,
}));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' }, registerPlugin: () => ({ setAdFree: mock.setAdFree, setAutoShow: vi.fn().mockResolvedValue({}), setSignedIn: vi.fn().mockResolvedValue({}), setSuppressed: mock.setSuppressed }) }));
vi.mock('@capacitor-community/admob', () => ({
  AdMob: { initialize: mock.initialize, addListener: (event: string, fn: () => void) => mock.listeners.set(event, fn), prepareRewardVideoAd: mock.prepareReward, prepareInterstitial: mock.prepareInterstitial, showRewardVideoAd: mock.showReward, showInterstitial: mock.showInterstitial },
  InterstitialAdPluginEvents: { Loaded: 'iLoaded', Showed: 'iShowed', Dismissed: 'iDismissed', FailedToShow: 'iFailedShow', FailedToLoad: 'iFailedLoad' },
  RewardAdPluginEvents: { Loaded: 'rLoaded', Showed: 'rShowed', Dismissed: 'rDismissed', FailedToShow: 'rFailedShow', FailedToLoad: 'rFailedLoad' },
}));
vi.mock('@/lib/billingService', () => ({ isAdFreeCached: () => mock.premium, isAdFreeUser: async () => mock.premium }));
vi.mock('@/lib/featureFlags', () => ({ isFeatureEnabled: () => false }));
vi.mock('@/lib/guestMode', () => ({ isGuestMode: () => false }));
vi.mock('@/lib/nativeAdOverlayVisibility', () => ({ isAdOverlayHidden: () => mock.overlay, subscribeAdOverlayHidden: () => () => {} }));
vi.mock('@/lib/nativeAdService', () => ({ waitForAdsSdkReady: async () => {} }));
vi.mock('@/lib/adLifecycle', () => ({ setAdAuthState: vi.fn(), beginFullscreenAd: vi.fn(), endFullscreenAd: vi.fn() }));
vi.mock('@/lib/postAdPromo', () => ({ maybeShowPostAdPromo: vi.fn() }));
vi.mock('@/config/adSystem', () => ({ useAdSystem: { subscribe: vi.fn() }, getAdConfig: () => ({ flags: { adsEnabled: true, rewardedAdsEnabled: true }, global: { simulationMode: false }, placements: mock.placements }) }));
vi.mock('@/services/adDecisionEngine', () => ({ canShowAd: mock.canShow, recordImpression: vi.fn(), shouldShowNavigationAd: vi.fn(), shouldShowStartupAd: vi.fn(), shouldShowResumeAd: vi.fn(), resetAdEngineStats: vi.fn() }));

beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); mock.listeners.clear(); mock.premium = false; mock.overlay = false; mock.placements = {}; mock.canShow.mockImplementation(() => ({ allow: true })); window.location.hash = '#/'; });
afterEach(() => { vi.useRealTimers(); });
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
  it('leaves the ad SDK off for ad-free users until they choose a rewarded ad, and starts it when the plan ends', async () => {
    mock.premium = true;
    let ads = await import('@/lib/adService');
    await ads.initAdMob(); await ads.refreshAdsForCurrentUser(); ads.setAuthenticatedForAds(true);
    await ads.showInterstitialAd();
    expect(mock.initialize).not.toHaveBeenCalled();
    expect((await ads.showRewardedAd('Earn Credits')).adShown).toBe(true);
    expect(mock.initialize).toHaveBeenCalledTimes(1);

    vi.resetModules(); mock.initialize.mockClear();
    ads = await import('@/lib/adService');
    await ads.initAdMob();
    mock.premium = false;
    await ads.refreshAdsForCurrentUser(); await ads.refreshAdsForCurrentUser();
    expect(mock.initialize).toHaveBeenCalledTimes(1);
  });
  it('concurrent allowed interstitial requests share one preparation', async () => {
    const ads = await import('@/lib/adService');
    await ads.initAdMob(); ads.setAuthenticatedForAds(true);
    await Promise.all([ads.showInterstitialAd(), ads.showInterstitialAd()]);
    expect(mock.prepareInterstitial).toHaveBeenCalledTimes(1);
  });
  it('waits longer after each failed load instead of asking on every action', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    mock.prepareInterstitial.mockRejectedValue(new Error('no fill'));
    const ads = await import('@/lib/adService');
    await ads.initAdMob(); ads.setAuthenticatedForAds(true);
    for (let i = 0; i < 4; i++) expect((await ads.showInterstitialAd()).adShown).toBe(false);
    expect(mock.prepareInterstitial).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 31_000);
    await ads.showInterstitialAd();
    vi.setSystemTime(Date.now() + 31_000);
    await ads.showInterstitialAd();
    expect(mock.prepareInterstitial).toHaveBeenCalledTimes(2);
    mock.prepareInterstitial.mockResolvedValue({});
  });
  it('keeps an ad for later when the user has moved on, then uses it without a new request', async () => {
    let finish = () => {};
    mock.prepareInterstitial.mockImplementationOnce(() => new Promise<void>(r => { finish = r; }));
    const ads = await import('@/lib/adService');
    await ads.initAdMob(); ads.setAuthenticatedForAds(true);
    const first = ads.showInterstitialAd();
    window.location.hash = '#/portfolio';
    finish();
    expect(await first).toMatchObject({ adShown: false, message: 'moved-on' });
    mock.overlay = true;
    expect((await ads.showInterstitialAd()).message).toBe('moved-on');
    mock.overlay = false;
    expect((await ads.showInterstitialAd()).adShown).toBe(true);
    expect(mock.prepareInterstitial).toHaveBeenCalledTimes(1);
    expect(mock.showInterstitial).toHaveBeenCalledTimes(1);
  });
  it('does not show an ad that was loaded over an hour ago', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000, shouldAdvanceTime: true });
    mock.overlay = true;
    const ads = await import('@/lib/adService');
    await ads.initAdMob(); ads.setAuthenticatedForAds(true);
    await ads.showInterstitialAd();
    mock.overlay = false;
    vi.setSystemTime(Date.now() + 60 * 60_000);
    expect((await ads.showInterstitialAd()).adShown).toBe(true);
    expect(mock.prepareInterstitial).toHaveBeenCalledTimes(2);
  });
  it('closing a rewarded ad early finishes without a reward', async () => {
    mock.showReward.mockImplementationOnce(() => new Promise(() => {}));
    const ads = await import('@/lib/adService');
    await ads.initAdMob(); ads.setAuthenticatedForAds(true);
    const result = ads.showRewardedAd('Earn Credits');
    await vi.waitFor(() => expect(mock.showReward).toHaveBeenCalled());
    mock.listeners.get('rDismissed')?.();
    expect(await result).toMatchObject({ granted: false, adShown: true, message: 'closed-early' });
  });
  it('a page without ads holds App Open back but keeps the loaded ad', async () => {
    mock.placements = { stock_detail_open: { enabled: false } };
    window.location.hash = '#/stock/TCS';
    const ads = await import('@/lib/adService');
    await ads.syncNativeAppOpenSuppression();
    await ads.syncNativeAppOpenSuppression();
    expect(mock.setAdFree.mock.calls).toEqual([[{ adFree: false }]]);
    expect(mock.setSuppressed.mock.calls).toEqual([[{ suppressed: true }]]);
    window.location.hash = '#/';
    await ads.syncNativeAppOpenSuppression();
    expect(mock.setSuppressed).toHaveBeenLastCalledWith({ suppressed: false });
  });
  it('does not hold up an action when no ad is allowed', async () => {
    mock.canShow.mockImplementation(() => ({ allow: false, reason: 'placement-disabled' }));
    const ads = await import('@/lib/adService');
    await ads.initAdMob(); ads.setAuthenticatedForAds(true);
    const started = performance.now();
    await ads.showAdBeforeAction();
    expect(performance.now() - started).toBeLessThan(200);
  });
  it('decides one stock opening once', async () => {
    mock.canShow.mockImplementation(() => ({ allow: false, reason: 'probability' }));
    const ads = await import('@/lib/adService');
    await ads.initAdMob(); ads.setAuthenticatedForAds(true);
    await ads.trackStockDetailOpenForAd('TCS');
    await ads.trackStockDetailOpenForAd('TCS');
    expect(mock.canShow).toHaveBeenCalledTimes(1);
  });
});

import { readFileSync } from 'node:fs';
import { render, waitFor, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  showBanner: vi.fn().mockResolvedValue(null),
  showNative: vi.fn().mockResolvedValue(null),
  suppressed: false,
}));
vi.mock('@capacitor/core', () => ({ Capacitor: {
  isNativePlatform: () => true, getPlatform: () => 'android',
} }));
vi.mock('@/lib/nativeAdService', () => ({
  showNativeAd: mocks.showNative, resolveTheme: () => 'dark',
  getNativeAdUnits: () => ({ prod: 'test', test: 'test' }),
}));
vi.mock('@/lib/bannerAdService', () => ({
  showBannerAd: mocks.showBanner, DEFAULT_BANNER_HEIGHT_DP: 60,
}));
vi.mock('@/lib/billingService', () => ({ isAdFreeCached: () => mocks.suppressed }));
vi.mock('@/config/adSystem', () => ({ getAdConfig: () => ({ flags: { adsEnabled: true } }) }));
vi.mock('@/lib/featureFlags', () => ({ isFeatureEnabled: () => false }));
vi.mock('@/lib/nativeAdOverlayVisibility', () => ({ subscribeAdOverlayHidden: () => () => {} }));
import NativeAdSlot from '@/components/ads/NativeAdSlot';

afterEach(() => { cleanup(); vi.clearAllMocks(); vi.restoreAllMocks(); mocks.suppressed = false; vi.unstubAllGlobals(); });

describe('banner loading', () => {
  it('starts eligible banners without waiting for intersection of a zero-height anchor', async () => {
    const observe = vi.fn();
    vi.stubGlobal('IntersectionObserver', class { observe = observe; disconnect = vi.fn(); });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, top: 0, bottom: 0, left: 0, right: 360, width: 360, height: 0, toJSON: () => ({}),
    });
    const { container, rerender } = render(<NativeAdSlot placement="portfolio_holdings" variant="banner" />);
    expect(container.firstElementChild).toHaveStyle({ height: '0px' });
    await waitFor(() => expect(mocks.showBanner).toHaveBeenCalledTimes(1));
    expect(observe).not.toHaveBeenCalled();
    rerender(<NativeAdSlot placement="portfolio_holdings" variant="banner" />);
    expect(mocks.showBanner).toHaveBeenCalledTimes(1);
  });

  it('asks for a banner far down the page only when scrolling brings it near', async () => {
    let top = window.innerHeight * 3;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
      x: 0, y: top, top, bottom: top, left: 0, right: 360, width: 360, height: 0, toJSON: () => ({}),
    }));
    render(<NativeAdSlot placement="movers_in_losers_top" variant="banner" />);
    window.dispatchEvent(new Event('scroll'));
    await new Promise(r => setTimeout(r, 60));
    expect(mocks.showBanner).not.toHaveBeenCalled();
    top = window.innerHeight * 1.5;
    window.dispatchEvent(new Event('scroll'));
    await waitFor(() => expect(mocks.showBanner).toHaveBeenCalledTimes(1));
  });

  it('does not load for ad-free users', () => {
    mocks.suppressed = true;
    const { container } = render(<NativeAdSlot placement="backtest_custom" variant="banner" />);
    expect(container).toBeEmptyDOMElement();
    expect(mocks.showBanner).not.toHaveBeenCalled();
  });

  it('keeps native cards lazy', () => {
    const observe = vi.fn();
    vi.stubGlobal('IntersectionObserver', class { observe = observe; disconnect = vi.fn(); });
    render(<NativeAdSlot placement="native_card" />);
    expect(observe).toHaveBeenCalledTimes(1);
    expect(mocks.showNative).not.toHaveBeenCalled();
  });
});

describe('themed Android launch artwork', () => {
  it('uses the explicit logo in both Android 12 launch themes', () => {
    const styles = readFileSync('android/app/src/main/res/values-v31/styles.xml', 'utf8');
    expect(styles.match(/@drawable\/splash_brand_icon/g)).toHaveLength(2);
    expect(styles).toContain('@color/algo_splash_light');
    expect(styles).toContain('@color/algo_splash_dark');
    expect(styles).not.toContain('@drawable/splash_icon_transparent');
  });
  it('starts on the brand splash drawable and resolves the saved theme before creation', () => {
    const drawable = readFileSync('android/app/src/main/res/drawable/launch_background.xml', 'utf8');
    expect(drawable).toContain('?android:colorBackground');
    expect(drawable).toContain('android:drawable="@drawable/splash"');
    const activity = readFileSync('android/app/src/main/java/com/algo/insight/MainActivity.java', 'utf8');
    expect(activity.indexOf('final boolean useDarkTheme = shouldUseDarkTheme();')).toBeLessThan(activity.indexOf('super.onCreate(savedInstanceState)'));
    const config = readFileSync('capacitor.config.ts', 'utf8');
    expect(config).toContain('launchAutoHide: false');
  });
  it('includes one new placement on each requested page', () => {
    expect(readFileSync('src/pages/Portfolio.tsx', 'utf8').match(/placement="portfolio_holdings"/g)).toHaveLength(1);
    expect(readFileSync('src/pages/BacktestPage.tsx', 'utf8').match(/placement="backtest_custom"/g)).toHaveLength(1);
  });
});

describe('App Open ad at a cold start', () => {
  const source = readFileSync('android/app/src/main/java/com/algo/insight/AppOpenAdManager.java', 'utf8');

  it('keeps the start-up chance until an ad has really arrived', () => {
    const body = source.slice(source.indexOf('private void maybeShowOnColdStart()'), source.indexOf('// ─── Process lifecycle'));
    const waits = body.indexOf('if (!isAdAvailable()) return;');
    expect(waits).toBeGreaterThan(-1);
    expect(waits).toBeLessThan(body.lastIndexOf('coldStartHandled = true;'));
  });

  it('may load before the WebView has sent the ad settings, but not show', () => {
    expect(source).toContain('!startupAutoShowEnabled && !resumeAutoShowEnabled && !policyOnLastTime');
  });
});

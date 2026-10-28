import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  loadBanner: vi.fn(), showNative: vi.fn().mockResolvedValue({ shown: true }),
  updateRect: vi.fn(), setHidden: vi.fn(), destroyNative: vi.fn(),
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' },
  registerPlugin: () => mocks,
}));
import { showBannerAd } from '@/lib/bannerAdService';
import type { NativeAdRect } from '@/lib/nativeAdService';

const rect = { x: 16, y: 200, width: 360, height: 0 } as NativeAdRect;
afterEach(() => { vi.clearAllMocks(); mocks.showNative.mockResolvedValue({ shown: true }); });

describe('adaptive banner dimensions', () => {
  it('uses the measured slot width and the SDK height in the committed layout', async () => {
    mocks.loadBanner.mockResolvedValue({ loaded: true, token: 'losers', heightDp: 72 });
    const prepare = vi.fn(async (height: number) => ({ ...rect, height }));
    const handle = await showBannerAd('movers_in_losers_top', rect, 359.6, prepare);
    expect(mocks.loadBanner).toHaveBeenCalledWith(expect.objectContaining({ placement: 'movers_in_losers_top', widthDp: 360 }));
    expect(prepare).toHaveBeenCalledWith(72);
    expect(mocks.showNative).toHaveBeenCalledWith(expect.objectContaining({ token: 'losers', width: 360, height: 72 }));
    expect(handle?.heightDp).toBe(72);
  });

  it('keeps concurrent stock and crypto banner heights token-scoped', async () => {
    mocks.loadBanner.mockImplementation(async ({ placement }) => ({
      loaded: true, token: placement, heightDp: placement === 'watchlist_gainers_top' ? 64 : 90,
    }));
    const [stock, crypto] = await Promise.all([
      showBannerAd('watchlist_gainers_top', rect, 360),
      showBannerAd('crypto_watchlist_gainers_top', rect, 412),
    ]);
    expect(stock?.heightDp).toBe(64);
    expect(crypto?.heightDp).toBe(90);
    expect(mocks.showNative).toHaveBeenCalledWith(expect.objectContaining({ token: 'watchlist_gainers_top', height: 64 }));
    expect(mocks.showNative).toHaveBeenCalledWith(expect.objectContaining({ token: 'crypto_watchlist_gainers_top', height: 90 }));
  });

  it('destroys a loaded banner instead of showing it without a committed slot', async () => {
    mocks.loadBanner.mockResolvedValue({ loaded: true, token: 'unmounted', heightDp: 72 });
    const handle = await showBannerAd('crypto_losers_top', rect, 360, async () => null);
    expect(handle).toBeNull();
    expect(mocks.destroyNative).toHaveBeenCalledWith({ token: 'unmounted' });
    expect(mocks.showNative).not.toHaveBeenCalled();
  });

  it('releases a loaded token when native attachment reports failure', async () => {
    mocks.loadBanner.mockResolvedValue({ loaded: true, token: 'failed-attach', heightDp: 72 });
    mocks.showNative.mockResolvedValue({ shown: false });
    expect(await showBannerAd('crypto_losers_top', rect, 360)).toBeNull();
    expect(mocks.destroyNative).toHaveBeenCalledWith({ token: 'failed-attach' });
  });

  it('releases a loaded token when native attachment rejects', async () => {
    mocks.loadBanner.mockResolvedValue({ loaded: true, token: 'rejected-attach', heightDp: 72 });
    mocks.showNative.mockRejectedValue(new Error('no content root'));
    expect(await showBannerAd('crypto_losers_top', rect, 360)).toBeNull();
    expect(mocks.destroyNative).toHaveBeenCalledWith({ token: 'rejected-attach' });
  });
});
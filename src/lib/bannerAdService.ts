/**
 * Google AdMob **adaptive banner** — TS bridge.
 *
 * Banners reuse the existing `NativeAd` Capacitor plugin (Android:
 * `NativeAdPlugin.java`, iOS: `NativeAdPlugin.swift`) because the positioning,
 * clipping, safe-zone and hide/show contract is identical to native ads: the
 * WebView renders a reserved placeholder, the plugin overlays the real AdView
 * at exactly that rect. Only the LOADING call differs (`loadBanner`), which
 * asks the SDK for an anchored adaptive banner at the slot's width.
 *
 * Ad unit ids are configuration, never hardcoded in UI components:
 *   VITE_ADMOB_BANNER_ANDROID / VITE_ADMOB_BANNER_IOS override the defaults,
 *   and Google's public test units are used in debug builds (Android decides
 *   via the debuggable flag, iOS via #if DEBUG).
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { NativeAdHandle, NativeAdRect } from '@/lib/nativeAdService';

interface BannerBridge {
  loadBanner(opts: {
    adUnitId: string;
    testAdUnitId?: string;
    placement: string;
    widthDp: number;
  }): Promise<{ loaded: boolean; token?: string; heightDp?: number; reason?: string }>;
  showNative(opts: NativeAdRect & { token: string }): Promise<{ shown: boolean }>;
  updateRect(opts: NativeAdRect & { token: string }): Promise<void>;
  setHidden(opts: { token?: string; hidden: boolean }): Promise<void>;
  destroyNative(opts: { token: string }): Promise<void>;
}

const Bridge = registerPlugin<BannerBridge>('NativeAd');

const DEFAULT_BANNER_UNITS = {
  android: {
    prod: 'ca-app-pub-8367984144739081/9190784213',
    test: 'ca-app-pub-3940256099942544/6300978111',
  },
  ios: {
    prod: 'ca-app-pub-8367984144739081/9142682756',
    test: 'ca-app-pub-3940256099942544/2934735716',
  },
} as const;

export function getBannerAdUnits(): { prod: string; test: string } {
  const ios = (() => {
    try { return Capacitor.getPlatform() === 'ios'; } catch { return false; }
  })();
  const env = import.meta.env as Record<string, string | undefined>;
  const override = ios ? env.VITE_ADMOB_BANNER_IOS : env.VITE_ADMOB_BANNER_ANDROID;
  const base = ios ? DEFAULT_BANNER_UNITS.ios : DEFAULT_BANNER_UNITS.android;
  return { prod: override || base.prod, test: base.test };
}

/** Typical anchored adaptive banner height for phone widths — reserved up-front. */
export const DEFAULT_BANNER_HEIGHT_DP = 60;

const isNative = (): boolean => {
  try {
    if (!Capacitor.isNativePlatform()) return false;
    const p = Capacitor.getPlatform();
    return p === 'android' || p === 'ios';
  } catch { return false; }
};

export interface BannerAdHandle extends NativeAdHandle {
  /** Real adaptive height reported by the SDK (dp / CSS px). */
  heightDp: number;
}

/**
 * Load + attach an adaptive banner at `rect`. Returns `null` on no-fill or any
 * failure so the caller can collapse the reserved container.
 */
export async function showBannerAd(
  placement: string,
  rect: NativeAdRect,
  widthDp: number,
  /**
   * Optional: called after the ad has LOADED but before it is shown. The
   * caller opens the visible slot and returns the committed, non-zero rect
   * (or null to abort). Lets the page show no gap while loading.
   */
  prepareRect?: (heightDp: number) => Promise<NativeAdRect | null>,
): Promise<BannerAdHandle | null> {
  if (!isNative()) return null;
  const { prod, test } = getBannerAdUnits();
  let loadedToken: string | undefined;
  try {
    const res = await Bridge.loadBanner({
      adUnitId: prod,
      testAdUnitId: test,
      placement,
      widthDp: Math.max(1, Math.round(widthDp)),
    });
    if (!res.loaded || !res.token) {
      console.warn('[BannerAd]', placement, 'load failed:', res.reason ?? 'no token returned');
      return null;
    }
    const token = res.token;
    loadedToken = token;
    const heightDp = res.heightDp && res.heightDp > 0 ? res.heightDp : DEFAULT_BANNER_HEIGHT_DP;
    let showRect: NativeAdRect = rect;
    if (prepareRect) {
      const prepared = await prepareRect(heightDp);
      if (!prepared || prepared.height < 1) {
        console.warn('[BannerAd]', placement, 'slot layout unavailable');
        try { await Bridge.destroyNative({ token }); } catch {}
        return null;
      }
      showRect = prepared;
    }
    const shown = await Bridge.showNative({ token, ...showRect, height: prepareRect ? showRect.height : heightDp });
    if (!shown.shown) {
      console.warn('[BannerAd]', placement, 'native attachment failed');
      try { await Bridge.destroyNative({ token }); } catch {}
      return null;
    }

    let destroyed = false;
    let inFlight = false;
    let pending: NativeAdRect | null = null;
    const flush = async () => {
      if (destroyed || inFlight || !pending) return;
      inFlight = true;
      const next = pending;
      pending = null;
      try { await Bridge.updateRect({ token, ...next }); } catch {}
      inFlight = false;
      if (pending && !destroyed) void flush();
    };

    return {
      token,
      heightDp,
      async destroy() {
        destroyed = true;
        pending = null;
        try { await Bridge.destroyNative({ token }); } catch {}
      },
      async updateRect(next) {
        pending = next;
        await flush();
      },
      async setHidden(hidden) {
        if (destroyed) return;
        try { await Bridge.setHidden({ token, hidden }); } catch {}
      },
    };
  } catch (error) {
    console.warn('[BannerAd]', placement, 'bridge failed:', error instanceof Error ? error.message : 'native error');
    if (loadedToken) {
      try { await Bridge.destroyNative({ token: loadedToken }); } catch {}
    }
    return null;
  }
}

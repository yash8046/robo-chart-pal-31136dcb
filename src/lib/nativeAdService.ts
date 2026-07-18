import { Capacitor, registerPlugin, PluginListenerHandle } from '@capacitor/core';
import { logEvent } from '@/lib/analytics';

/**
 * Google AdMob Native Ad — TS bridge to the native NativeAdPlugin.
 *
 * Renders an Android NativeAdView as an OVERLAY on top of the WebView,
 * positioned to match a placeholder <NativeAdSlot /> in React. The React
 * component reports its bounding rect and lifecycle (mount/scroll/unmount)
 * to this service, which forwards through the Capacitor bridge.
 *
 * Web / non-native → all methods are no-ops that resolve immediately, so
 * <NativeAdSlot /> collapses to nothing without breaking pages.
 */

interface NativeAdPlugin {
  preloadNative(opts: { adUnitId: string; testAdUnitId?: string; placement: string }): Promise<void>;
  loadNative(opts: { adUnitId: string; testAdUnitId?: string; placement: string }): Promise<{ loaded: boolean; token?: string; reason?: string }>;
  showNative(opts: { token: string; x: number; y: number; width: number; height: number }): Promise<{ shown: boolean }>;
  updateRect(opts: { token: string; x: number; y: number; width: number; height: number }): Promise<void>;
  destroyNative(opts: { token: string }): Promise<void>;
  addListener(eventName: string, cb: (data: any) => void): Promise<PluginListenerHandle>;
}

const NativeAd = registerPlugin<NativeAdPlugin>('NativeAd');

const isNative = (): boolean => {
  try { return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'; }
  catch { return false; }
};

// Analytics wire-up (one-time).
let analyticsHooked = false;
function hookAnalyticsOnce() {
  if (analyticsHooked || !isNative()) return;
  analyticsHooked = true;
  const events = ['nativeAdRequested', 'nativeAdLoaded', 'nativeAdFailed', 'nativeAdShown'] as const;
  events.forEach((evt) => {
    NativeAd.addListener(evt, (data) => {
      try { logEvent(evt, data || {}); } catch {}
    }).catch(() => {});
  });
}

export interface NativeAdHandle {
  token: string;
  destroy(): Promise<void>;
  updateRect(rect: DOMRect | { x: number; y: number; width: number; height: number }): Promise<void>;
}

export async function preloadNativeAd(adUnitId: string, placement: string, testAdUnitId?: string): Promise<void> {
  if (!isNative()) return;
  hookAnalyticsOnce();
  try { await NativeAd.preloadNative({ adUnitId, testAdUnitId, placement }); } catch {}
}

/**
 * Load + show at the given rect. Returns a handle for updateRect/destroy,
 * or `null` on no-fill/failure so the caller can collapse the placeholder.
 */
export async function showNativeAd(
  adUnitId: string,
  testAdUnitId: string | undefined,
  placement: string,
  rect: { x: number; y: number; width: number; height: number },
): Promise<NativeAdHandle | null> {
  if (!isNative()) return null;
  hookAnalyticsOnce();
  try {
    const res = await NativeAd.loadNative({ adUnitId, testAdUnitId, placement });
    if (!res.loaded || !res.token) {
      console.warn('[NativeAd] load failed', { placement, reason: res.reason });
      return null;
    }
    const token = res.token;
    await NativeAd.showNative({ token, x: rect.x, y: rect.y, width: rect.width, height: rect.height });
    return {
      token,
      async destroy() { try { await NativeAd.destroyNative({ token }); } catch {} },
      async updateRect(next) {
        try {
          await NativeAd.updateRect({
            token,
            x: (next as any).x ?? (next as DOMRect).left,
            y: (next as any).y ?? (next as DOMRect).top,
            width: next.width,
            height: next.height,
          });
        } catch {}
      },
    };
  } catch (err) {
    console.warn('[NativeAd] bridge error', { placement, error: err });
    return null;
  }
}

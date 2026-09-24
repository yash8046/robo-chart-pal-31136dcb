import { Capacitor } from '@capacitor/core';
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
  showNative(opts: NativeAdRect & { token: string }): Promise<{ shown: boolean }>;
  updateRect(opts: NativeAdRect & { token: string }): Promise<void>;
  /** Hide/show the Android overlay WITHOUT destroying the loaded ad. */
  setHidden(opts: { token?: string; hidden: boolean }): Promise<void>;
  destroyNative(opts: { token: string }): Promise<void>;
  whenAdsReady(): Promise<{ ready: boolean; initMs: number }>;
  getDiagnostics(): Promise<Record<string, number | boolean>>;
  addListener(eventName: string, cb: (data: any) => void): Promise<PluginListenerHandle>;
}


export interface NativeAdRect {
  x: number;
  y: number;
  width: number;
  height: number;
  /** px cropped from the top of the ad (e.g. hidden behind a fixed header). */
  clipTop?: number;
  /** px cropped from the bottom (e.g. behind the Buy/Sell/SIP action bar). */
  clipBottom?: number;
  /** Rectangles, relative to the ad, where the WebView must remain visible/tappable. */
  exclusions?: NativeAdExclusionRect[];
  /** Monotonic geometry revision; Android ignores older bridge deliveries. */
  revision?: number;
  /** Active in-app theme, so native ad text contrasts with the WebView behind it. */
  theme?: 'light' | 'dark';
}

export interface NativeAdExclusionRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** Corner radius in CSS pixels. Half the width/height produces a circle. */
  radius?: number;
}

const NativeAd = registerPlugin<NativeAdPlugin>('NativeAd');

/**
 * Native ad units are PER PLATFORM — an Android unit id never fills on iOS
 * (and vice versa), which is why the iOS overlay silently rendered nothing.
 * Single source of truth for every caller (slots + cold-start warmup).
 */
const NATIVE_AD_UNITS = {
  android: {
    prod: 'ca-app-pub-8367984144739081/6950227741',
    test: 'ca-app-pub-3940256099942544/2247696110',
  },
  ios: {
    prod: 'ca-app-pub-8367984144739081/6482550775',
    test: 'ca-app-pub-3940256099942544/3986624511',
  },
} as const;

export function getNativeAdUnits(): { prod: string; test: string } {
  try {
    return Capacitor.getPlatform() === 'ios' ? NATIVE_AD_UNITS.ios : NATIVE_AD_UNITS.android;
  } catch {
    return NATIVE_AD_UNITS.android;
  }
}

/**
 * The native ad container is transparent, so its text must follow the IN-APP
 * theme (user-toggleable) rather than the OS night-mode resource qualifier —
 * otherwise light mode renders white text on a light surface (unreadable).
 */
export function resolveTheme(): 'light' | 'dark' {
  try {
    return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
  } catch {
    return 'dark';
  }
}

/**
 * Native ad overlays now exist on BOTH platforms:
 *  - Android: NativeAdPlugin.java + NativeAdManager.java
 *  - iOS:     ios/App/App/NativeAdPlugin.swift (same JS API)
 */
const isNative = (): boolean => {
  try {
    if (!Capacitor.isNativePlatform()) return false;
    const p = Capacitor.getPlatform();
    return p === 'android' || p === 'ios';
  } catch { return false; }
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

/**
 * Resolves once the Mobile Ads SDK finished initializing natively (single
 * init path). No-op resolve on web / older builds.
 */
export async function waitForAdsSdkReady(timeoutMs = 8000): Promise<void> {
  if (!isNative()) return;
  try {
    // iOS: no JS timeout — native readiness waits for the user's App Tracking
    // Transparency answer, so ads never load while the prompt is showing.
    if (Capacitor.getPlatform() === 'ios') { await NativeAd.whenAdsReady(); return; }
    await Promise.race([
      NativeAd.whenAdsReady(),
      new Promise((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  } catch {}
}

/** Production diagnostics: nativeAdPositionUpdateCount, live ad counts, init ms. */
export async function getNativeAdDiagnostics(): Promise<Record<string, number | boolean> | null> {
  if (!isNative()) return null;
  try { return await NativeAd.getDiagnostics(); } catch { return null; }
}

export interface NativeAdHandle {
  token: string;
  destroy(): Promise<void>;
  updateRect(rect: NativeAdRect): Promise<void>;
  /** Toggle Android view visibility; the loaded ad is kept alive. */
  setHidden(hidden: boolean): Promise<void>;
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
  rect: NativeAdRect,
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
    await NativeAd.showNative({ token, ...rect });
    let destroyed = false;
    let updateInFlight = false;
    let pendingRect: NativeAdRect | null = null;

    // Capacitor bridge calls are asynchronous. Sending one update per animation
    // frame used to queue stale positions faster than Android could apply them,
    // so the overlay kept drifting after the WebView had stopped scrolling.
    // Keep at most one native update in flight and always replace the pending
    // value with the newest absolute DOM rect. No position is accumulated.
    const flushLatestRect = async () => {
      if (destroyed || updateInFlight || !pendingRect) return;
      updateInFlight = true;
      const next = pendingRect;
      pendingRect = null;
      try {
        await NativeAd.updateRect({ token, ...next });
      } catch {}
      updateInFlight = false;
      if (pendingRect && !destroyed) void flushLatestRect();
    };

    return {
      token,
      async destroy() {
        destroyed = true;
        pendingRect = null;
        try { await NativeAd.destroyNative({ token }); } catch {}
      },
      async updateRect(next) {
        pendingRect = next;
        await flushLatestRect();
      },
      async setHidden(hidden) {
        if (destroyed) return;
        try { await NativeAd.setHidden({ token, hidden }); } catch {}
      },

    };
  } catch (err) {
    console.warn('[NativeAd] bridge error', { placement, error: err });
    return null;
  }
}

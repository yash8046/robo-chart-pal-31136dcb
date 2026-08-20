import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  showNativeAd,
  type NativeAdExclusionRect,
  type NativeAdHandle,
  type NativeAdRect,
} from '@/lib/nativeAdService';
import { subscribeAdOverlayHidden } from '@/lib/nativeAdOverlayVisibility';
import { isAdFreeCached } from '@/lib/billingService';
import { getAdConfig } from '@/config/adSystem';
import { isFeatureEnabled } from '@/lib/featureFlags';

// Native Android chooses TEST when the installed app is debuggable and PROD in release APKs.
// Vite builds Capacitor assets in production mode even for debug APKs, so do not rely on import.meta.env.DEV here.
const PRODUCTION_NATIVE_AD_UNIT_ID = 'ca-app-pub-8367984144739081/6950227741';
const TEST_NATIVE_AD_UNIT_ID = 'ca-app-pub-3940256099942544/2247696110';

const AD_HEIGHT_DP = 280;


/**
 * Reserves vertical space and asks the native side to overlay a Google
 * AdMob Native Ad exactly on top of this element.
 *
 * Positioning contract:
 * - The reserved <div> always occupies AD_HEIGHT_DP in normal document flow,
 *   before AND after the ad loads, so nothing shifts.
 * - The native overlay is mirrored from one authoritative absolute DOMRect.
 *   Scroll/layout events schedule at most one measurement per paint, while the
 *   native bridge coalesces updates so stale coordinates can never accumulate.
 * - The overlay is CLIPPED (native side) to the region between the viewport
 *   top and the top edge of any fixed bottom chrome marked with
 *   `data-ad-safe-zone` (the Buy / Sell / SIP action bar), so it can never
 *   paint over or intercept taps on those controls.
 * - Web / non-native, ad-free, kill-switch, or load failure → renders nothing.
 */
export default function NativeAdSlot({
  placement,
  className,
  style,
}: {
  placement: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const handleRef = useRef<NativeAdHandle | null>(null);
  const overlayHiddenRef = useRef(false);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  // Global gates — same logic as the interstitial/rewarded path.
  const gated = (() => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return true;
    if (isAdFreeCached()) return true;
    try {
      if (getAdConfig().flags.adsEnabled === false) return true;
      if (isFeatureEnabled('ads_global_kill', false)) return true;
    } catch {}
    return false;
  })();

  // A native AdMob view lives ABOVE the WebView in the Android view hierarchy,
  // so no CSS can raise a modal over it. While any dialog / sheet /
  // confirmation is open the overlay is hidden natively (ad stays loaded).
  const resyncRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (gated) return;
    return subscribeAdOverlayHidden((hidden) => {
      overlayHiddenRef.current = hidden;
      void handleRef.current?.setHidden(hidden);
      // Re-measure after the modal closes: the page may have scrolled underneath.
      if (!hidden) resyncRef.current?.();
    });
  }, [gated]);



  useEffect(() => {
    if (gated) return;
    let cancelled = false;
    const el = ref.current;
    if (!el) return;

    // Lower boundary the overlay may occupy: viewport bottom, or the top edge
    // of fixed edge chrome (Buy/Sell/SIP bar) that horizontally overlaps.
    // Floating safe zones such as AlgoBot are precise rectangular cut-outs;
    // they must not crop a full-width strip out of the native ad.
    // Safe-zone element lookups are CACHED. querySelectorAll on every scroll
    // frame was forcing style/layout work inside the scroll handler.
    let chromeZones: HTMLElement[] = [];
    let botZones: HTMLElement[] = [];
    const refreshZones = () => {
      chromeZones = Array.from(
        document.querySelectorAll<HTMLElement>(
          '[data-ad-safe-zone]:not([data-ad-safe-zone="algobot"]):not([data-ad-safe-zone="algobot-greeting"])',
        ),
      );
      botZones = Array.from(
        document.querySelectorAll<HTMLElement>(
          '[data-ad-safe-zone="algobot"], [data-ad-safe-zone="algobot-greeting"]',
        ),
      );
    };
    refreshZones();
    const zoneRefreshTimer = window.setInterval(refreshZones, 1500);

    const bottomBoundary = (left: number, right: number) => {
      let boundary = window.innerHeight;
      for (const z of chromeZones) {
        const r = z.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        if (r.right <= left || r.left >= right) continue;
        if (r.top < boundary) boundary = r.top;
      }
      return boundary;
    };

    const exclusionRects = (adRect: DOMRect): NativeAdExclusionRect[] => {
      const exclusions: NativeAdExclusionRect[] = [];
      for (const zone of botZones) {
        const r = zone.getBoundingClientRect();
        const left = Math.max(adRect.left, r.left);
        const top = Math.max(adRect.top, r.top);
        const right = Math.min(adRect.right, r.right);
        const bottom = Math.min(adRect.bottom, r.bottom);
        if (right <= left || bottom <= top) continue;
        exclusions.push({
          left: Math.round(left - adRect.left),
          top: Math.round(top - adRect.top),
          right: Math.round(right - adRect.left),
          bottom: Math.round(bottom - adRect.top),
          radius: zone.dataset.adSafeZone === 'algobot'
            ? Math.round(Math.min(right - left, bottom - top) / 2)
            : Math.round(parseFloat(getComputedStyle(zone).borderRadius) || 0),
        });
      }
      return exclusions;
    };

    const measure = (): NativeAdRect => {
      const r = el.getBoundingClientRect();
      const bottom = bottomBoundary(r.left, r.right);
      // Snap to whole CSS pixels: sub-pixel deltas during momentum scrolling
      // were making the overlay appear to wobble against the page content.
      const top = Math.round(r.top);
      const left = Math.round(r.left);
      return {
        x: left,
        y: top,
        width: Math.round(r.width),
        height: Math.round(r.height),
        clipTop: Math.max(0, 0 - top),
        clipBottom: Math.max(0, top + Math.round(r.height) - Math.round(bottom)),
        exclusions: exclusionRects(r),
      };
    };


    const same = (a: NativeAdRect | null, b: NativeAdRect) =>
      !!a &&
      Math.abs(a.x - b.x) < 0.5 &&
      Math.abs(a.y - b.y) < 0.5 &&
      Math.abs(a.width - b.width) < 0.5 &&
      Math.abs(a.height - b.height) < 0.5 &&
      Math.abs((a.clipTop ?? 0) - (b.clipTop ?? 0)) < 0.5 &&
      Math.abs((a.clipBottom ?? 0) - (b.clipBottom ?? 0)) < 0.5 &&
      JSON.stringify(a.exclusions ?? []) === JSON.stringify(b.exclusions ?? []);

    let lastSent: NativeAdRect | null = null;
    let revision = 0;
    let frame = 0;
    let offscreen = false;
    const syncPosition = () => {
      frame = 0;
      const h = handleRef.current;
      if (!h) return;
      if (document.hidden) return; // never drive native views while backgrounded
      if (overlayHiddenRef.current) return; // modal open: overlay is GONE natively
      const raw = el.getBoundingClientRect();
      // Fully outside the viewport: the native overlay is already clipped to
      // nothing, so stop sending bridge traffic entirely until it comes back.
      const nowOffscreen = raw.bottom <= 0 || raw.top >= window.innerHeight;
      if (nowOffscreen && offscreen) return;
      offscreen = nowOffscreen;
      const rect = measure();
      if (same(lastSent, rect)) return;
      lastSent = rect;
      void h.updateRect({ ...rect, revision: ++revision });
    };

    const schedulePositionSync = () => {
      if (frame) return;
      frame = requestAnimationFrame(syncPosition);
    };

    let loadStarted = false;
    const startLoad = async () => {
      if (loadStarted || cancelled) return;
      loadStarted = true;
      // Measure at the moment of attach so the overlay appears already in place.
      const handle = await showNativeAd(
        PRODUCTION_NATIVE_AD_UNIT_ID,
        TEST_NATIVE_AD_UNIT_ID,
        placement,
        { ...measure(), revision: ++revision },
      );
      if (cancelled) {
        handle?.destroy();
        return;
      }
      if (!handle) {
        setFailed(true);
        return;
      }
      handleRef.current = handle;
      lastSent = null;
      setLoaded(true);
      // A modal may have opened while the ad was in flight.
      if (overlayHiddenRef.current) {
        void handle.setHidden(true);
        return;
      }
      // Sync against the rect as of the frame the overlay actually attached.
      void handle.updateRect({ ...measure(), revision: ++revision });
    };


    // Lazy-load: request the ad only once the slot is near the viewport.
    let io: IntersectionObserver | null = null;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (e.isIntersecting) {
              startLoad();
              io?.disconnect();
              io = null;
              break;
            }
          }
        },
        { rootMargin: '200px 0px' },
      );
      io.observe(el);
    } else {
      startLoad();
    }

    // The stock/crypto pages scroll inside nested overflow containers, so use
    // capture to observe the actual scroller. This does not accumulate deltas:
    // every sync derives a fresh absolute viewport rect from the DOM anchor.
    window.addEventListener('scroll', schedulePositionSync, { capture: true, passive: true });
    window.addEventListener('resize', schedulePositionSync, { passive: true });
    window.visualViewport?.addEventListener('resize', schedulePositionSync, { passive: true });
    document.addEventListener('visibilitychange', schedulePositionSync);
    const resizeObserver = 'ResizeObserver' in window ? new ResizeObserver(schedulePositionSync) : null;
    resizeObserver?.observe(el);
    resyncRef.current = () => {
      lastSent = null;
      schedulePositionSync();
    };

    return () => {
      cancelled = true;
      resyncRef.current = null;
      io?.disconnect();
      window.removeEventListener('scroll', schedulePositionSync, { capture: true });
      window.removeEventListener('resize', schedulePositionSync);
      window.visualViewport?.removeEventListener('resize', schedulePositionSync);
      resizeObserver?.disconnect();
      window.clearInterval(zoneRefreshTimer);
      document.removeEventListener('visibilitychange', schedulePositionSync);
      if (frame) cancelAnimationFrame(frame);
      const h = handleRef.current;
      handleRef.current = null;
      h?.destroy();
    };
  }, [gated, placement]);

  if (gated) return null;

  // The container reserves its full height from first paint and never resizes
  // when the ad arrives — the native overlay is drawn on top of exactly this
  // box, so nothing in the page moves on load. On no-fill/failure it collapses
  // to zero height instead of leaving a blank block.
  const reservedHeight = failed ? 0 : AD_HEIGHT_DP;

  return (
    <div
      ref={ref}
      className={className}
      style={{
        position: 'relative',
        width: '100%',
        maxWidth: '100%',
        height: reservedHeight,
        minHeight: reservedHeight,
        overflow: 'hidden',
        contain: 'layout paint',
        background: 'transparent',
        border: 'none',
        boxShadow: 'none',
        pointerEvents: 'none',
        ...style,
      }}
      aria-hidden
    >
      {!loaded && !failed && (
        <div
          className="w-full h-full rounded-2xl bg-muted/10 animate-pulse"
          style={{ minHeight: AD_HEIGHT_DP }}
        />
      )}
    </div>
  );

}

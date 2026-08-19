import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { showNativeAd, type NativeAdHandle, type NativeAdRect } from '@/lib/nativeAdService';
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
 * - The native overlay is mirrored onto that rect every animation frame while
 *   the slot is on screen (no scroll listeners, no timeouts). Because the
 *   mirror runs per-frame, the overlay tracks the scroll instead of lagging
 *   behind and appearing to "hover".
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

  useEffect(() => {
    if (gated) return;
    let cancelled = false;
    const el = ref.current;
    if (!el) return;

    // Lower boundary the overlay may occupy: viewport bottom, or the top edge
    // of any fixed safe zone (Buy/Sell/SIP bar) that horizontally overlaps.
    const bottomBoundary = (left: number, right: number) => {
      let boundary = window.innerHeight;
      const zones = document.querySelectorAll<HTMLElement>('[data-ad-safe-zone]');
      zones.forEach((z) => {
        const r = z.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return;
        if (r.right <= left || r.left >= right) return;
        if (r.top < boundary) boundary = r.top;
      });
      return boundary;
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
      };
    };


    const same = (a: NativeAdRect | null, b: NativeAdRect) =>
      !!a &&
      Math.abs(a.x - b.x) < 0.5 &&
      Math.abs(a.y - b.y) < 0.5 &&
      Math.abs(a.width - b.width) < 0.5 &&
      Math.abs(a.height - b.height) < 0.5 &&
      Math.abs((a.clipTop ?? 0) - (b.clipTop ?? 0)) < 0.5 &&
      Math.abs((a.clipBottom ?? 0) - (b.clipBottom ?? 0)) < 0.5;

    let lastSent: NativeAdRect | null = null;
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const h = handleRef.current;
      if (!h) return;
      const rect = measure();
      if (same(lastSent, rect)) return;
      lastSent = rect;
      h.updateRect(rect);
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
        measure(),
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
      // Sync against the rect as of the frame the overlay actually attached.
      handle.updateRect(measure());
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

    frame = requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      io?.disconnect();
      cancelAnimationFrame(frame);
      const h = handleRef.current;
      handleRef.current = null;
      h?.destroy();
    };
  }, [gated, placement]);

  if (gated) return null;
  if (failed) return null;

  return (
    <div
      ref={ref}
      className={className}
      style={{
        position: 'relative',
        width: '100%',
        height: AD_HEIGHT_DP,
        minHeight: AD_HEIGHT_DP,
        overflow: 'hidden',
        background: 'transparent',
        border: 'none',
        boxShadow: 'none',
        ...style,
      }}
      aria-hidden
    >
      {!loaded && (
        <div
          className="w-full h-full rounded-2xl bg-muted/10 animate-pulse"
          style={{ minHeight: AD_HEIGHT_DP }}
        />
      )}
    </div>

  );
}

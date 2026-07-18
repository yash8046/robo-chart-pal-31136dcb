import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { showNativeAd, type NativeAdHandle } from '@/lib/nativeAdService';
import { isAdFreeCached } from '@/lib/billingService';
import { getAdConfig } from '@/config/adSystem';
import { isFeatureEnabled } from '@/lib/featureFlags';

// Native Android chooses TEST when the installed app is debuggable and PROD in release APKs.
// Vite builds Capacitor assets in production mode even for debug APKs, so do not rely on import.meta.env.DEV here.
const PRODUCTION_NATIVE_AD_UNIT_ID = 'ca-app-pub-8367984144739081/6950227741';
const TEST_NATIVE_AD_UNIT_ID = 'ca-app-pub-3940256099942544/2247696110';

const AD_HEIGHT_DP = 280;

// Reserved pixel band at the bottom of the viewport where floating action buttons
// live (Buy/Sell/SIP action bar, AlgoBot FAB, bottom nav). If the ad rect would
// intersect this band while the user scrolls, we park the native overlay
// offscreen so it never intercepts touches on those buttons.
const SAFE_BOTTOM_PX = 140;
// Same guard for the top status bar / sticky headers.
const SAFE_TOP_PX = 56;
// Park position when the slot is hidden — well outside any device viewport.
const OFFSCREEN_X = -100000;
const OFFSCREEN_Y = -100000;

/**
 * Reserves vertical space and asks the native side to overlay a Google
 * AdMob Native Ad exactly on top of this element.
 *
 * Behavior:
 * - Web / non-native → renders nothing.
 * - Ad-free / kill-switch → renders nothing.
 * - Lazy-loads: only requests an ad when the slot enters the viewport
 *   (IntersectionObserver) so it never blocks initial page render.
 * - When the slot scrolls off-screen or intersects the bottom action-bar
 *   safe zone, the native overlay is parked off-screen so it can't block
 *   Buy/Sell/SIP/AlgoBot buttons underneath.
 * - Load failure / no-fill after 3 retries (native side) → collapses.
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

    // Rect of the slot as-is in the viewport.
    const rawRect = () => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    };

    // If the slot would collide with the top/bottom safe zones or is
    // off-screen, return a parked (off-screen) rect instead so the native
    // overlay can never intercept taps on floating action bars.
    const visibleRect = () => {
      const r = rawRect();
      const vh = window.innerHeight;
      const collidesBottom = r.y + r.height > vh - SAFE_BOTTOM_PX;
      const collidesTop = r.y < SAFE_TOP_PX;
      const offscreen = r.y + r.height <= 0 || r.y >= vh;
      if (collidesBottom || collidesTop || offscreen) {
        return { x: OFFSCREEN_X, y: OFFSCREEN_Y, width: r.width, height: r.height };
      }
      return r;
    };

    let raf = 0;
    const reposition = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const h = handleRef.current;
        if (!h) return;
        h.updateRect(visibleRect());
      });
    };

    let loadStarted = false;
    const startLoad = async () => {
      if (loadStarted || cancelled) return;
      loadStarted = true;
      // Let layout settle so first measurement is stable.
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      if (cancelled) return;
      const handle = await showNativeAd(
        PRODUCTION_NATIVE_AD_UNIT_ID,
        TEST_NATIVE_AD_UNIT_ID,
        placement,
        visibleRect(),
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
      setLoaded(true);
    };

    // Lazy-load: request the ad only once the slot is near the viewport.
    // This is what keeps stock/crypto detail pages fast — we no longer fire
    // 3 native ad requests up-front.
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

    window.addEventListener('scroll', reposition, { capture: true, passive: true });
    window.addEventListener('resize', reposition, { passive: true });
    const ro = 'ResizeObserver' in window ? new ResizeObserver(reposition) : null;
    ro?.observe(el);

    return () => {
      cancelled = true;
      io?.disconnect();
      window.removeEventListener('scroll', reposition, { capture: true } as any);
      window.removeEventListener('resize', reposition);
      ro?.disconnect();
      if (raf) cancelAnimationFrame(raf);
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
        width: '100%',
        height: AD_HEIGHT_DP,
        ...style,
      }}
      aria-hidden
    >
      {!loaded && (
        <div
          className="w-full h-full rounded-2xl border border-border/20 bg-card/40 animate-pulse"
          style={{ minHeight: AD_HEIGHT_DP }}
        />
      )}
    </div>
  );
}

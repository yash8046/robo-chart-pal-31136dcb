import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { showNativeAd, type NativeAdHandle } from '@/lib/nativeAdService';
import { isAdFreeCached } from '@/lib/billingService';
import { getAdConfig } from '@/config/adSystem';
import { isFeatureEnabled } from '@/lib/featureFlags';

// Centralized ad-unit IDs (kept in sync with adService.ts).
const USE_TEST_ADS: boolean = (import.meta as any).env?.DEV === true;
const NATIVE_AD_UNIT_ID = USE_TEST_ADS
  ? 'ca-app-pub-3940256099942544/2247696110'
  : 'ca-app-pub-8367984144739081/6950227741';

const AD_HEIGHT_DP = 280;

/**
 * Reserves vertical space and asks the native side to overlay a Google
 * AdMob Native Ad exactly on top of this element.
 *
 * Behavior:
 * - Web / non-native → renders nothing.
 * - Ad-free / kill-switch → renders nothing.
 * - Load failure / no-fill after 3 retries (native side) → collapses (no empty space).
 * - On scroll/resize → repositions the native view; on unmount → destroys.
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

    const rectFor = (): { x: number; y: number; width: number; height: number } => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    };

    (async () => {
      // Wait one frame so layout settles before we measure.
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      if (cancelled) return;
      const rect = rectFor();
      const handle = await showNativeAd(NATIVE_AD_UNIT_ID, placement, rect);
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
    })();

    // Reposition on scroll/resize. Throttle with rAF.
    let raf = 0;
    const reposition = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const h = handleRef.current;
        if (!h) return;
        h.updateRect(rectFor());
      });
    };
    // Any scrollable ancestor. Capture-phase catches nested scroll containers.
    window.addEventListener('scroll', reposition, { capture: true, passive: true });
    window.addEventListener('resize', reposition, { passive: true });
    const ro = 'ResizeObserver' in window ? new ResizeObserver(reposition) : null;
    ro?.observe(el);

    return () => {
      cancelled = true;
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

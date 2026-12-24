import { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  showNativeAd,
  type NativeAdExclusionRect,
  type NativeAdHandle,
  type NativeAdRect,
  resolveTheme,
  getNativeAdUnits,
} from '@/lib/nativeAdService';
import { showBannerAd, DEFAULT_BANNER_HEIGHT_DP } from '@/lib/bannerAdService';
import { subscribeAdOverlayHidden } from '@/lib/nativeAdOverlayVisibility';
import { isAdFreeCached } from '@/lib/billingService';
import { getAdConfig } from '@/config/adSystem';
import { isFeatureEnabled } from '@/lib/featureFlags';

// Native Android chooses TEST when the installed app is debuggable and PROD in release APKs.
// Vite builds Capacitor assets in production mode even for debug APKs, so do not rely on import.meta.env.DEV here.
// Per-platform units (Android ids never fill on iOS).
const { prod: PRODUCTION_NATIVE_AD_UNIT_ID, test: TEST_NATIVE_AD_UNIT_ID } = getNativeAdUnits();

const AD_HEIGHT_DP = 280;
/** Screens ahead of the visible area in which a banner starts loading. */
const BANNER_LEAD_SCREENS = 1;

/**
 * Single source of truth for "an ad slot may not exist at all".
 *
 * Exported so wrappers (BannerAdSlot) can avoid rendering ANY spacing /
 * padding for users who never see ads (web, ad-free subscribers, kill switch).
 */
export function areAdSlotsSuppressed(): boolean {
  // Native ad overlays exist on BOTH platforms:
  //   Android → NativeAdPlugin.java, iOS → NativeAdPlugin.swift (same JS API).
  try {
    if (!Capacitor.isNativePlatform()) return true;
    const platform = Capacitor.getPlatform();
    if (platform !== 'android' && platform !== 'ios') return true;
    if (isAdFreeCached()) return true;
    if (getAdConfig().flags.adsEnabled === false) return true;
    if (isFeatureEnabled('ads_global_kill', false)) return true;
  } catch {}
  return false;
}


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
  variant = 'native',
  onEmpty,
}: {
  placement: string;
  className?: string;
  style?: React.CSSProperties;
  /** `native` = 280dp native ad card, `banner` = anchored adaptive banner. */
  variant?: 'native' | 'banner';
  /** `true` while this slot occupies no space at all (gated / no-fill). */
  onEmpty?: (empty: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const handleRef = useRef<NativeAdHandle | null>(null);
  // Adaptive banners report their real height once loaded; until then the
  // typical anchored-banner height is reserved so nothing jumps on load.
  const [bannerHeight, setBannerHeight] = useState(DEFAULT_BANNER_HEIGHT_DP);
  const slotHeight = variant === 'banner' ? bannerHeight : AD_HEIGHT_DP;
  const overlayHiddenRef = useRef(false);
  const mountHashRef = useRef(typeof window !== 'undefined' ? window.location.hash.split('?')[0] : '');
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  // Global gates — same logic as the interstitial/rewarded path. Resolved once
  // per mount: the checks read cached entitlement + feature-flag state, and the
  // parent re-renders on every live price tick, so calling them on each render
  // put avoidable work on the main thread during scrolling.
  const gated = useMemo(() => areAdSlotsSuppressed(), []);

  // Tell the wrapper whether this slot takes up any room at all, so paddings /
  // margins around it collapse for ad-free users, before the ad exists, and on
  // no-fill. Nothing is reserved until a real ad reports itself loaded — that
  // removes the pulsing placeholder and the load-time height jump.
  // Reserve the banner box as soon as the slot is eligible (not only after
  // load) so the native view is never measured against a 0px placeholder.
  // Banners: no visible space while loading; the slot opens only once the ad
  // has loaded, and the native view is shown after that layout commits
  // (prepareRect below) — so it never sees a 0px rect. Native cards keep
  // their always-reserved box.
  const empty = gated || failed || (variant === 'banner' && !loaded);
  useEffect(() => {
    onEmpty?.(empty);
  }, [empty, onEmpty]);


  // A native AdMob view lives ABOVE the WebView in the Android view hierarchy,
  // so no CSS can raise a modal over it. While any dialog / sheet /
  // confirmation is open the overlay is hidden natively (ad stays loaded).
  const resyncRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (gated) return;
    return subscribeAdOverlayHidden((hidden) => {
      if (!hidden && window.location.hash.split('?')[0] !== mountHashRef.current) return;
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
    // of ANY registered safe zone (fixed Buy/Sell/SIP bar, AlgoBot bubble,
    // AlgoBot greeting) that horizontally overlaps this slot.
    //
    // AlgoBot used to be sent down as a rounded EXCLUSION cut-out in the native
    // clip Path. That is unreliable: the AdMob MediaView can be backed by a
    // Surface, which Canvas.clipPath cannot punch a hole in — the result was the
    // black circle behind the bubble. Cropping the overlay's bottom edge above
    // the bubble is a pure geometry operation on the host view and therefore
    // always correct on every device.
    //
    // Safe-zone lookups are CACHED and refreshed by a MutationObserver (no
    // polling timer): querySelectorAll per scroll frame forced style+layout.
    let safeZones: HTMLElement[] = [];
    const refreshZones = () => {
      safeZones = Array.from(
        document.querySelectorAll<HTMLElement>('[data-ad-safe-zone],[data-ad-safe-zone-top]'),
      );
    };
    refreshZones();
    const zoneObserver =
      'MutationObserver' in window
        ? new MutationObserver(() => {
            // Live prices change the page many times a frame: look the zones up once, when measuring.
            zonesDirty = true;
            schedulePositionSync();
          })
        : null;
    zoneObserver?.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-ad-safe-zone', 'data-ad-safe-zone-top'],
    });

    // WIDE safe zones (fixed Buy/Sell/SIP action bars) crop the overlay's
    // bottom edge. Zones marked `data-ad-safe-zone-top` (sticky headers / tab
    // bars) crop the overlay's TOP edge instead — while scrolling UP the ad
    // would otherwise paint over the sticky header and the content sliding
    // beneath it. SMALL zones (the circular AlgoBot bubble / its greeting)
    // must NOT crop the whole ad — that was clipping the INSTALL button. They
    // are sent down as precise rounded EXCLUSION cut-outs instead, so only the
    // area directly behind the bubble is freed.
    const WIDE_ZONE_RATIO = 0.5;

    const measure = (): NativeAdRect => {
      const r = el.getBoundingClientRect();
      // SUB-PIXEL on purpose. Rounding the scroll-dependent Y to whole CSS px
      // made the native overlay step by 1 CSS px (2–3 device px) at arbitrary
      // moments during a smooth scroll — that step, against smoothly scrolling
      // WebView content, is exactly the visible wiggle. Fractional values are
      // passed straight through to the native layer, which positions in
      // floating point.
      const top = r.top;
      const left = r.left;
      const width = r.width;
      const height = r.height;
      const right = left + width;
      const bottomEdge = top + height;

      let boundary = window.innerHeight;
      let topBoundary = 0;
      const exclusions: NativeAdExclusionRect[] = [];

      for (const z of safeZones) {
        const zr = z.getBoundingClientRect();
        if (zr.width <= 0 || zr.height <= 0) continue;
        if (zr.right <= left || zr.left >= right) continue;
        if (zr.bottom <= top || zr.top >= bottomEdge) continue;

        const isTopZone =
          z.hasAttribute('data-ad-safe-zone-top') &&
          zr.width >= width * WIDE_ZONE_RATIO;
        if (isTopZone) {
          if (zr.bottom > topBoundary) topBoundary = zr.bottom;
          continue;
        }

        if (zr.width >= width * WIDE_ZONE_RATIO) {
          if (zr.top < boundary) boundary = zr.top;
          continue;
        }

        // Small floating element: rounded cut-out relative to the ad rect,
        // clamped to the ad bounds with a small breathing margin.
        const m = 4;
        const exLeft = Math.max(0, Math.round(zr.left - left) - m);
        const exTop = Math.max(0, Math.round(zr.top - top) - m);
        const exRight = Math.min(width, Math.round(zr.right - left) + m);
        const exBottom = Math.min(height, Math.round(zr.bottom - top) + m);
        if (exRight <= exLeft || exBottom <= exTop) continue;
        exclusions.push({
          left: exLeft,
          top: exTop,
          right: exRight,
          bottom: exBottom,
          radius: Math.min(exRight - exLeft, exBottom - exTop) / 2,
        });
      }

      return {
        x: left,
        y: top,
        width,
        height,
        clipTop: Math.max(0, topBoundary - top),
        clipBottom: Math.max(0, bottomEdge - boundary),
        exclusions,
        theme: resolveTheme(),
      };
    };


    const exKey = (r: NativeAdRect) =>
      (r.exclusions ?? [])
        .map((e) => `${Math.round(e.left)},${Math.round(e.top)},${Math.round(e.right)},${Math.round(e.bottom)}`)
        .join('|');

    // Sub-pixel epsilon: with fractional geometry a 0.5 px dead band would hold
    // the overlay back until the error grew, then snap it — the wiggle again.
    const same = (a: NativeAdRect | null, b: NativeAdRect) =>
      !!a &&
      Math.abs(a.x - b.x) < 0.02 &&
      Math.abs(a.y - b.y) < 0.02 &&
      Math.abs(a.width - b.width) < 0.02 &&
      Math.abs(a.height - b.height) < 0.02 &&
      Math.abs((a.clipTop ?? 0) - (b.clipTop ?? 0)) < 0.02 &&
      Math.abs((a.clipBottom ?? 0) - (b.clipBottom ?? 0)) < 0.02 &&
      a.theme === b.theme &&
      exKey(a) === exKey(b);



    let lastSent: NativeAdRect | null = null;
    let revision = 0;
    let frame = 0;
    let offscreen = false;
    let zonesDirty = false;
    const syncPosition = () => {
      frame = 0;
      if (document.hidden) return; // never drive native views while backgrounded
      const h = handleRef.current;
      if (!h) {
        if (variant === 'banner') void startLoad();
        return;
      }
      if (overlayHiddenRef.current) return; // modal open: overlay is GONE natively
      const raw = el.getBoundingClientRect();
      // Fully outside the viewport: the native overlay is already clipped to
      // nothing, so stop sending bridge traffic entirely until it comes back.
      const nowOffscreen = raw.bottom <= 0 || raw.top >= window.innerHeight;
      if (nowOffscreen && offscreen) return;
      offscreen = nowOffscreen;
      if (zonesDirty) { zonesDirty = false; refreshZones(); }
      const rect = measure();
      // Never push a collapsed rect to an active native view; wait for layout.
      if (rect.height < 1 || rect.width < 1) return;
      if (same(lastSent, rect)) return;
      lastSent = rect;
      void h.updateRect({ ...rect, revision: ++revision });
    };

    const schedulePositionSync = () => {
      if (frame) return;
      frame = requestAnimationFrame(syncPosition);
    };

    // In-app theme toggle → push new text colors to the native overlay.
    const themeObserver =
      'MutationObserver' in window
        ? new MutationObserver(() => {
            lastSent = null;
            schedulePositionSync();
          })
        : null;
    themeObserver?.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    let loadStarted = false;
    const startLoad = async () => {
      if (loadStarted || cancelled) return;
      if (zonesDirty) { zonesDirty = false; refreshZones(); }
      // Measure at the moment of attach so the overlay appears already in place.
      const m0 = measure();
      // A collapsed Custom Backtest pane has no width. Wait until it opens
      // rather than requesting a 1dp adaptive ad that cannot fit the page.
      if (variant === 'banner' && m0.width < 1) return;
      // A banner far down the page is often never reached; ask for it when it is about a screen away.
      // Plain geometry, because an IntersectionObserver is unreliable on this zero-height anchor.
      if (variant === 'banner' && (m0.y > window.innerHeight * (1 + BANNER_LEAD_SCREENS) || m0.y < -window.innerHeight * BANNER_LEAD_SCREENS)) return;
      loadStarted = true;
      const rect = {
        ...m0,
        height: m0.height >= 1 ? m0.height : (variant === 'banner' ? DEFAULT_BANNER_HEIGHT_DP : AD_HEIGHT_DP),
        revision: ++revision,
      };
      const handle =
        variant === 'banner'
          ? await showBannerAd(placement, rect, rect.width || el.clientWidth, async (h) => {
              if (cancelled) return null;
              setBannerHeight(h);
              setLoaded(true);
              // Wait for React to commit and the browser to lay out the opened
              // slot (frame-synced, not a timer), then measure a real rect.
              for (let i = 0; i < 6; i++) {
                await new Promise<void>((r) => requestAnimationFrame(() => r()));
                if (cancelled) return null;
                const m = measure();
                if (m.height >= 1 && m.width >= 1) return { ...m, revision: ++revision };
              }
              return null;
            })
          : await showNativeAd(
              PRODUCTION_NATIVE_AD_UNIT_ID,
              TEST_NATIVE_AD_UNIT_ID,
              placement,
              rect,
            );
      if (handle && variant === 'banner' && 'heightDp' in handle) {
        setBannerHeight((handle as { heightDp: number }).heightDp);
      }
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
      // Re-sync AFTER React commits the adaptive height: one rAF-coalesced,
      // deduped, non-zero measurement instead of a synchronous stale one.
      schedulePositionSync();
    };


    // Eligible banners near the visible area begin loading at mount; the rest when scrolling brings
    // them within a screen (syncPosition). Native cards use the observer below. The wrapper has
    // already enforced splash, session, consent and entitlement gates.
    let io: IntersectionObserver | null = null;
    if (variant === 'banner') {
      void startLoad();
    } else if ('IntersectionObserver' in window) {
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
        { rootMargin: '600px 0px' },
      );
      io.observe(el);
    } else {
      startLoad();
    }

    // The stock/crypto pages scroll inside nested overflow containers, so use
    // capture to observe the actual scroller. This does not accumulate deltas:
    // every sync derives a fresh absolute viewport rect from the DOM anchor.
    // Other scrollers (the ticker strip, chip rows) do not move this slot.
    const onScroll = (e: Event) => { if (!(e.target instanceof Node) || e.target.contains(el)) schedulePositionSync(); };
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('resize', schedulePositionSync, { passive: true });
    window.visualViewport?.addEventListener('resize', schedulePositionSync, { passive: true });
    document.addEventListener('visibilitychange', schedulePositionSync);
    const resizeObserver = 'ResizeObserver' in window ? new ResizeObserver(() => {
      if (variant === 'banner') void startLoad();
      schedulePositionSync();
    }) : null;
    resizeObserver?.observe(el);
    // Content ABOVE the slot (async price cards, charts, AI panels) changes the
    // slot's absolute Y without any scroll event. Observing the document body
    // keeps the native overlay glued to the placeholder in those cases.
    resizeObserver?.observe(document.body);
    resyncRef.current = () => {
      lastSent = null;
      schedulePositionSync();
    };

    // Native ad views live outside the WebView, so a page reload (pull-to-
    // refresh) or route change never removes them by itself. Destroy before
    // reload, and hide the moment the route this slot belongs to is left
    // (exit animations keep the old page mounted briefly).
    const destroyNow = () => {
      const h = handleRef.current;
      handleRef.current = null;
      cancelled = true;
      void h?.destroy();
    };
    const mountHash = window.location.hash.split('?')[0];
    let routeHidden = false;
    const onRoute = () => {
      const away = window.location.hash.split('?')[0] !== mountHash;
      if (away === routeHidden) return;
      routeHidden = away;
      overlayHiddenRef.current = away;
      void handleRef.current?.setHidden(away);
      if (!away) { lastSent = null; schedulePositionSync(); }
    };
    window.addEventListener('algo:pull-refresh', destroyNow);
    window.addEventListener('pagehide', destroyNow);
    window.addEventListener('beforeunload', destroyNow);
    window.addEventListener('hashchange', onRoute);
    window.addEventListener('popstate', onRoute);

    return () => {
      cancelled = true;
      resyncRef.current = null;
      window.removeEventListener('algo:pull-refresh', destroyNow);
      window.removeEventListener('pagehide', destroyNow);
      window.removeEventListener('beforeunload', destroyNow);
      window.removeEventListener('hashchange', onRoute);
      window.removeEventListener('popstate', onRoute);
      io?.disconnect();
      window.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('resize', schedulePositionSync);
      window.visualViewport?.removeEventListener('resize', schedulePositionSync);
      resizeObserver?.disconnect();
      zoneObserver?.disconnect();
      themeObserver?.disconnect();
      document.removeEventListener('visibilitychange', schedulePositionSync);
      if (frame) cancelAnimationFrame(frame);
      const h = handleRef.current;
      handleRef.current = null;
      h?.destroy();
    };
  }, [gated, placement, variant]);

  if (gated) return null;

  // Banner-sized from mount (stable while loading); collapses only on no-fill.
  void loaded;
  const reservedHeight = failed || (variant === 'banner' && !loaded) ? 0 : slotHeight;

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
    />
  );

}

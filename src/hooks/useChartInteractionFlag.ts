import { useEffect, type RefObject } from 'react';
import type { IChartApi } from 'lightweight-charts';

/**
 * Toggles `data-interacting="true"` on `scopeRef` while the user is panning,
 * pinching or scrolling the chart. The flag is removed ~140ms after activity stops.
 *
 * Pair with the CSS rule `[data-interacting="true"] .chart-overlay-fx`
 * (see src/index.css) which strips backdrop-filter, box-shadow, transitions
 * and animations on overlays during interaction. This is the single biggest
 * win for Android WebView smoothness — backdrop-blur over a redrawing canvas
 * costs ~5–10ms per frame on mid-range Android.
 *
 * Inputs:
 *  - chart: the lightweight-charts API (provides time-range change events)
 *  - scopeRef: the element to flag (typically the chart container's parent)
 *  - canvasContainerRef: the chart container that owns the <canvas> (used to
 *      catch multi-touch pinch starts before the chart library reacts)
 */
export function useChartInteractionFlag(
  chart: IChartApi | null,
  scopeRef: RefObject<HTMLElement>,
  canvasContainerRef: RefObject<HTMLElement>,
) {
  useEffect(() => {
    const scope = scopeRef.current;
    if (!scope) return;

    let idleTimer: number | null = null;
    let active = false;

    const setActive = () => {
      if (!active) {
        active = true;
        scope.setAttribute('data-interacting', 'true');
      }
      if (idleTimer != null) window.clearTimeout(idleTimer);
      // 140ms ≈ ~8 frames. Long enough to coalesce a fling, short enough
      // that shadows/blurs return promptly after the gesture stops.
      idleTimer = window.setTimeout(() => {
        active = false;
        scope.removeAttribute('data-interacting');
        idleTimer = null;
      }, 140);
    };

    // 1) Chart-driven activity: range changes from pan / wheel / pinch / inertia.
    let unsubRange: (() => void) | null = null;
    if (chart) {
      const handler = () => setActive();
      try {
        chart.timeScale().subscribeVisibleLogicalRangeChange(handler);
        unsubRange = () => {
          try { chart.timeScale().unsubscribeVisibleLogicalRangeChange(handler); } catch {}
        };
      } catch {}
    }

    // 2) Touch-driven activity on the canvas container — fires BEFORE the
    //    chart processes the gesture, eliminating the first-frame flicker
    //    where blur is still active when the user starts to drag.
    const canvasEl = canvasContainerRef.current;
    const onPointer = () => setActive();
    const onTouch = () => setActive();
    const onWheel = () => setActive();

    if (canvasEl) {
      canvasEl.addEventListener('pointerdown', onPointer, { passive: true });
      canvasEl.addEventListener('pointermove', onPointer, { passive: true });
      canvasEl.addEventListener('touchstart', onTouch, { passive: true });
      canvasEl.addEventListener('touchmove', onTouch, { passive: true });
      canvasEl.addEventListener('wheel', onWheel, { passive: true });
    }

    return () => {
      if (idleTimer != null) window.clearTimeout(idleTimer);
      unsubRange?.();
      if (canvasEl) {
        canvasEl.removeEventListener('pointerdown', onPointer);
        canvasEl.removeEventListener('pointermove', onPointer);
        canvasEl.removeEventListener('touchstart', onTouch);
        canvasEl.removeEventListener('touchmove', onTouch);
        canvasEl.removeEventListener('wheel', onWheel);
      }
      scope.removeAttribute('data-interacting');
    };
  }, [chart, scopeRef, canvasContainerRef]);
}

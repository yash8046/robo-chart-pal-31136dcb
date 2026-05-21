# Android WebView Performance Pass — Notifications + Charts

Two surgical optimization passes. Web stays identical; Android-only conditionals where the cost is worth it.

## Scope (what changes)

1. **Notification panel** (`NotificationCenter.tsx`, `ui/sheet.tsx`, `useNotifications.ts`, `index.css`)
2. **Chart interactions** (`TradingChart.tsx`, `CryptoChart.tsx`, `ChartDrawingTools.tsx`, `ChartOverlay.tsx`, `index.css`)
3. **One shared helper** (`src/lib/isNative.ts`) — single source of truth for `Capacitor.isNativePlatform()` so we don't re-import everywhere.

Nothing outside these files is touched. No design/feature regressions; no quality loss.

---

## Issue 1 — Notification panel/history jank on Android

### Root causes identified
- **Backdrop-blur on the Sheet overlay + close button** (`backdrop-blur` on `ui/sheet.tsx`) — Android WebView re-rasterizes blur every frame during the slide-in. This alone causes the choppy open.
- **Animated soft glow shadows** (`shadow-[0_10px_30px_-18px_hsl(var(--primary)/0.65)]` on every unread row) — large blur-radius shadows + scale hover transitions are recomposited each frame.
- **`hover:scale-[1.01]` + `active:scale-[0.98]`** transitions on every notification card — on touch, the `:hover` state stays sticky on Android and re-runs transitions on scroll.
- **Sheet unmounts on close** — every re-open re-creates the whole list, fires `useNotifications` re-derive, and re-runs `personalize` over all items.
- **`animate-fade-in` on every row** — runs even when re-mounting after a re-open, costing the first frame after the panel opens.

### Fixes
1. **Strip blur during native motion**: replace `backdrop-blur` on `SheetOverlay` and the close button with a plain `bg-black/60` on native; keep blur on web. Wrap in a class toggled by `IS_NATIVE`.
2. **Drop animated shadows + scale on cards on native**: shadows become a static `border-primary/30` ring; remove `hover:scale-*` and `active:scale-*` on touch devices (we already have `TapScale` elsewhere if we want feedback).
3. **GPU-promote the sheet content**: add `transform: translateZ(0); will-change: transform` to the Sheet's `SheetContent` root only while opening (CSS class), then remove `will-change` after animation ends to avoid permanent layer cost.
4. **Keep notification rows lightweight**:
   - Memoize each row into a `NotificationRow` component with `React.memo` so list re-renders (e.g. unread count change) don't re-render every row.
   - Stable keys (already in place — verify).
   - Remove `animate-fade-in` on rows after first paint (only animate the first 8 visible, skip on re-open).
5. **Smooth scroll container**: add `-webkit-overflow-scrolling: touch; overscroll-behavior: contain; transform: translateZ(0)` to the ScrollArea viewport inside the sheet (CSS only).
6. **Touch responsiveness**: add `touch-action: pan-y` to the panel body so Android skips the 300ms gesture-resolution wait.

Expected: panel opens in one frame, list scrolls at 60fps, no shadow flicker.

---

## Issue 2 — Chart zoom/pan/draw lag on Android

### Root causes identified
- Charts use **lightweight-charts** (canvas). Library itself is fast; the lag is from **React re-renders during gestures** and **competing touch handlers** above the canvas.
- `ChartOverlay.tsx` (1950 lines) wraps the canvas with absolutely-positioned overlays (crosshair labels, indicator legend, drawing tools). Many overlays use `useState` updated on every pointer move → re-render storms.
- `ChartDrawingTools.tsx` uses `onTouchMove={(e) => e.stopPropagation()}` on a top-level element, which **swallows the native passive-scroll fast-path** and forces every touch through the JS thread.
- Window `resize` + `visualViewport.resize` listeners are not debounced → keyboard show/hide on Android triggers full chart `applyOptions({width, height})` on each pixel.
- Missing `touch-action: none` on the chart canvas wrapper → Android WebView still attempts native scroll arbitration on each touch.

### Fixes
1. **Isolate chart from React re-renders during interaction**:
   - Replace `useState` for live crosshair/price values inside `ChartOverlay` with `useRef` + direct DOM writes (`el.textContent = ...`). Eliminates ~60 re-renders/sec while panning.
   - Wrap chart container in `React.memo` with a custom equality check ignoring transient props.
2. **Fix touch-action / passive listeners**:
   - Add `style={{ touchAction: 'none' }}` on the chart canvas wrapper in `TradingChart.tsx` + `CryptoChart.tsx`.
   - Remove `onTouchMove stopPropagation` in `ChartDrawingTools.tsx`; instead use a sibling overlay with `pointer-events-none` and only enable pointer events on the active tool.
   - For drawing-tool listeners, attach with `{ passive: true }` where we don't call `preventDefault`.
3. **Debounce resize**:
   - rAF-throttle the resize handler in both chart files (one applyOptions per frame max).
   - Skip resize calls when width/height didn't change (cheap diff before `applyOptions`).
4. **GPU-promote chart wrappers**: `transform: translateZ(0); contain: strict;` on the chart container so overlays repaint independently of the canvas layer.
5. **Reduce overlay paint cost during gesture**:
   - Add a `data-interacting` attribute on the chart wrapper, set during pan/zoom, that disables shadows/blur on overlay chips via CSS.
6. **Drawing tools panel** stays mounted (already is); just ensure it doesn't re-render on chart redraws by memoizing.

Expected: pinch/pan at native 60fps, no React work during gesture, draw tools respond instantly.

---

## Implementation order

```text
1. src/lib/isNative.ts                       (new, 5 lines)
2. src/components/ui/sheet.tsx               (overlay blur conditional)
3. src/components/NotificationCenter.tsx     (memo rows, drop shadows on native, touch-action)
4. src/index.css                             (.chart-gpu, .sheet-gpu, [data-interacting] rules)
5. src/components/TradingChart.tsx           (touch-action, rAF resize, contain)
6. src/components/CryptoChart.tsx            (touch-action, rAF resize, contain)
7. src/components/ChartDrawingTools.tsx      (remove stopPropagation, passive listeners)
8. src/components/ChartOverlay.tsx           (ref-based crosshair updates, data-interacting toggle)
```

## Verification

- Build succeeds (auto-checked by harness).
- Web preview: open notification panel → unchanged visually; scroll list → unchanged.
- Web preview: chart zoom/pan/draw → unchanged.
- Android (user verifies after `npx cap sync`): panel opens in one frame, no blur flicker, chart pinch at 60fps.

## Out of scope (explicitly NOT touching)

- No chart-library swap, no virtualization library, no Motion/Framer changes elsewhere, no design-system colors/spacing, no business logic, no edge functions.

## Risk

Low. Every native-only change is gated on `isNative()`; web behavior is byte-identical. Worst case rollback = revert two small CSS additions and one helper.

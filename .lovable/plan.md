
# Smart Money Concepts (SMC) Module — Implementation Spec

A beginner-first SMC overlay layer for the Charts page. Adds one new bottom-toolbar button that opens a bottom sheet with **Presets / Custom / Learn** tabs. All detection is pure, client-side, memoized, and rendered through `lightweight-charts` primitives so overlays stay glued to candles on pan/zoom.

---

## 1. Feature Overview

- New chart layer: BOS, CHoCH, FVG, Liquidity Sweep, Equal Highs/Lows, Bullish/Bearish Order Blocks.
- Two entry modes: **Preset** (one tap) and **Custom** (per-concept toggles).
- **Learn** tab with plain-language cards — no ICT jargon as the primary label.
- Persists per user under `smc_settings_v1` in localStorage, keyed by `${symbol}:${timeframe}` with a `default` fallback.
- Coexists with existing EMA/SMA/RSI/MACD/BB/ATR overlays and drawing tools. SMC is an additive layer with its own clear-all.
- Compliance: SMC outputs are **observational only**. No buy/sell/long/short/enter/exit copy anywhere — only neutral phrasing ("structure broken upward", "imbalance zone", "liquidity taken"). All tooltips end with the existing "AI Insight — not financial advice" footer pattern.

---

## 2. Technical Architecture

### 2.1 Files to create

```text
src/lib/smcDetector.ts             # pure detection (no React, no DOM)
src/lib/smcTypes.ts                # shared event/zone types + Preset enum
src/lib/smcPresets.ts              # preset definitions + descriptions
src/lib/smcStorage.ts              # localStorage read/write for smc_settings_v1
src/lib/chartPrimitives/
  rectanglePrimitive.ts            # ISeriesPrimitive for FVG + Order Block zones
src/hooks/useSmcAnalysis.ts        # memoized detector runner
src/hooks/useSmcRenderer.ts        # binds detector output to chart primitives
src/components/smc/
  SmcButton.tsx                    # bottom-toolbar entry
  SmcBottomSheet.tsx               # Tabs host (Presets / Custom / Learn)
  SmcPresetsTab.tsx
  SmcCustomTab.tsx
  SmcLearnTab.tsx
  SmcSettingsSheet.tsx             # Advanced settings (push from Custom)
  SmcConceptCard.tsx               # reusable card for Learn + Custom info
  SmcOnboardingSheet.tsx           # 3-step first-run sheet
  SmcEmptyState.tsx
```

Reuse: `ToolBottomSheet.tsx` as the sheet shell, `Tabs` from `src/components/ui/tabs.tsx`, `Switch` for toggles, existing haptics + analytics helpers.

### 2.2 Detector contract (`src/lib/smcDetector.ts`)

Inputs use the same OHLCV shape as `binanceApi.ts` / `yahooFinance.ts`:

```ts
type Candle = { time: number; open: number; high: number; low: number; close: number; volume?: number };
```

Pure exported functions (one per concept, independently callable):

- `detectSwings(candles, { lookback }): SwingPoint[]` — fractal pivots, internal helper but exported for reuse.
- `detectBOS(candles, config): BOSEvent[]`
- `detectCHoCH(candles, config): CHoCHEvent[]`
- `detectFVG(candles, config): FVGZone[]`
- `detectLiquiditySweeps(candles, config): SweepEvent[]`
- `detectEqualHighsLows(candles, config): EqualLevel[]`
- `detectOrderBlocks(candles, config): OrderBlockZone[]`
- `runSmc(candles, smcConfig): SmcResult` — orchestrator that calls only enabled detectors.

All functions are synchronous, allocation-light, and capped to the last 1,000 candles (same ceiling as backtest engines). Each event/zone carries `{ id, kind, startTime, endTime?, priceTop?, priceBottom?, price?, strength: 'low'|'med'|'high', label }`.

### 2.3 Detection rules (v1 defaults)

- **Swings:** 3-bar fractal (high[i] > high[i±1..lookback], same for lows). `lookback` 2 (Scalping) / 3 (Balanced) / 5 (Swing).
- **BOS:** close beyond the most recent confirmed swing high (bullish) or low (bearish) **in the direction of the prior trend**.
- **CHoCH:** close beyond the most recent confirmed opposite-side swing, **against** the prior trend (first such break after a BOS sequence).
- **FVG bullish:** `low[i] > high[i-2]` (3-candle imbalance); zone = `[high[i-2], low[i]]`. Bearish mirror. Filter by `minSizePct` (default 0.05% of mid price).
- **Liquidity Sweep:** wick beyond a prior swing high/low by `> sweepBufferPct` (default 0.03%) but candle closes back inside. Marker at sweep candle.
- **Equal Highs/Lows:** ≥2 swings within `eqTolerancePct` (default 0.05%) of each other within last N=50 swings.
- **Order Blocks:** last opposite-color candle preceding a BOS impulse; zone = that candle's body (open↔close), extended right until mitigated (a later candle's body trades through it). Mark mitigated OBs faded.
- **Mitigation sweep:** zones tagged `mitigated:true` once price closes through them; auto-clean if `autoCleanOldSignals` enabled.

### 2.4 Memoization

`useSmcAnalysis(candles, symbol, timeframe, config)` caches by `(symbol|timeframe|candles.length|lastCandleTime|hash(config))`. Re-runs only when those change. If a run exceeds 50 ms (measured via `performance.now()`), log a single warning to console and to analytics (`smc_perf_slow`). Web Worker is a flagged fast-follow, not v1.

### 2.5 Rendering — strict mapping to lightweight-charts primitives

| SMC item | Primitive | Notes |
|---|---|---|
| BOS marker | `candleSeries.setMarkers()` | shape `arrowUp`/`arrowDown`, position `aboveBar`/`belowBar`, text `BOS` (or `Break ↑`/`Break ↓` if "Plain labels" on) |
| CHoCH marker | `setMarkers()` | shape `circle`, color amber, text `CHoCH` / `Trend Shift` |
| Liquidity Sweep | `setMarkers()` | shape `arrowDown`/`arrowUp` at wick extreme, text `Sweep` |
| Equal Highs/Lows | `createPriceLine()` on candle series | dashed, lightweight, auto-removed when stale |
| FVG zone | Custom `ISeriesPrimitive` (`rectanglePrimitive.ts`) | filled rect with 12% opacity, 1px border at 30% opacity |
| Order Block zone | Same custom primitive, different palette | bullish = green tint, bearish = red tint; mitigated = 50% desaturated |

**All markers from BOS / CHoCH / Sweep are merged into one `setMarkers()` call per render** (library only supports a single marker array per series) and combined with any pre-existing candlestick-pattern markers from `candlestickPatterns.ts`. Render-order convention: price action → indicator overlays → SMC zones (primitives) → SMC markers (on series) → drawing tools (topmost). Drawing tools already render on a separate canvas layer above.

A single shared "overlay budget" constant `MAX_VISIBLE_OVERLAYS = 40` is enforced across SMC zones + indicator overlay lines. SMC keeps newest N zones (configurable `maxZones`, default 12) so it never starves indicators.

### 2.6 Storage (`src/lib/smcStorage.ts`)

```ts
type SmcSettings = {
  enabled: boolean;
  mode: 'preset' | 'custom';
  preset: 'beginner' | 'balanced' | 'advanced' | 'scalping' | 'swing' | null;
  toggles: {
    bos: boolean; choch: boolean;
    fvg: boolean; sweep: boolean; equalHL: boolean;
    obBull: boolean; obBear: boolean;
  };
  advanced: {
    bosSensitivity: 'low' | 'med' | 'high'; // maps to swing lookback 5/3/2
    fvgMinSizePct: number;                  // default 0.05
    maxZones: number;                       // default 12
    autoCleanOldSignals: boolean;           // default true
    mtfConfirm: boolean;                    // default false
    showLabels: boolean;                    // default true
    compactMode: boolean;                   // default false (smaller markers/zones)
  };
  onboardingSeenAt: number | null;
};
```

Key: `smc_settings_v1`. Per-(symbol,timeframe) override stored as `smc_settings_v1::${symbol}:${tf}`; falls back to `smc_settings_v1::default`. Mirrors `saved_strategies` / `backtest_last_preset_v1` patterns.

---

## 3. User Flow

1. User taps **SMC** in bottom toolbar (icon between Indicators and Drawing Tools).
2. First-ever tap → `SmcOnboardingSheet` (3 cards, ≤20 s). On finish → Presets tab with **Balanced** highlighted as recommended.
3. Subsequent taps → bottom sheet opens directly on last-used tab.
4. Picking a preset applies instantly, chart updates, sheet auto-closes after 600 ms with a subtle confirmation toast ("Balanced SMC applied").
5. **Custom** tab → toggles apply live; no Apply button.
6. Top-right of sheet header: a small `Clear` button (removes all SMC overlays, sets `enabled:false`) and a settings gear (opens `SmcSettingsSheet`).
7. Tapping any concept's `i` icon anywhere opens the matching **Learn** card in a nested sheet.

---

## 4. UX & Mobile Screens

All sheets use existing `ToolBottomSheet` (`bottomOffset=56`, `heightPct=72` for main, `60` for settings, `80` for Learn). Min 44 px touch targets. Safe-area respected. Light + dark theme via existing tokens — no hardcoded colors.

### 4.1 Bottom-toolbar button

- Icon: `Crosshair`-like custom or `Sparkles` from lucide (final: `Workflow` icon, labeled `SMC`).
- Position: in the existing tool row, immediately after the Indicators (`fx`) button and before the Drawing Tools button.
- Active state: filled background with `primary` tint when `smcSettings.enabled === true`. Small dot badge when any signals are currently visible.

### 4.2 Sheet header

```text
[ SMC ]                       [Clear] [⚙]
Tabs: Presets | Custom | Learn
```

### 4.3 Presets tab layout

Vertical list of preset cards (each 88 px tall):

```text
┌───────────────────────────────────────────┐
│ [icon]  Balanced                Recommended│
│         BOS · CHoCH · FVG · Sweeps         │
│         Best for most traders              │
│                                  [ Apply ] │
└───────────────────────────────────────────┘
```

Selected preset shows a left accent bar + filled Apply replaced with `✓ Active`.

Preset visual preview: 64×40 inline mini-illustration (static SVG asset) showing the concept shapes — not a live chart.

### 4.4 Custom tab layout

Sections with section headers, each row:

```text
[icon] Break of Structure          [toggle]
       Price broke a key high/low.  [i]
```

Sections: **Structure** (BOS, CHoCH) · **Liquidity** (Sweep, Equal Highs, Equal Lows) · **Imbalances** (FVG) · **Institutional Zones** (Bullish OB, Bearish OB).

Bottom of tab: "Reset to Balanced" text button.

### 4.5 Learn tab layout

Scrollable list of 5 `SmcConceptCard`s (BOS, CHoCH, FVG, Sweep, OB). Each card:

```text
┌───────────────────────────────────────────┐
│  [Illustration 320×140]                    │
│  Break of Structure (BOS)                  │
│  Price broke the previous important        │
│  high or low.                              │
│                                            │
│  Why it matters                            │
│  Often signals the current trend is        │
│  continuing.                               │
│                                            │
│  Example                                   │
│  Price had been making higher highs, then  │
│  pushed above the latest one — that push   │
│  is a BOS.                                 │
└───────────────────────────────────────────┘
```

Illustrations are static SVGs in `src/assets/smc/` (5 files). No animations required for v1.

---

## 5. Preset Logic

| Preset | Enabled toggles | Advanced overrides | Best timeframes |
|---|---|---|---|
| Beginner | BOS, CHoCH | sensitivity `med`, maxZones 6, labels on, compact on | any |
| Balanced *(default)* | BOS, CHoCH, FVG, Sweep | sensitivity `med`, maxZones 12 | 15m–4h |
| Advanced | BOS, CHoCH, FVG, Sweep, OB Bull, OB Bear, EqualHL | sensitivity `high`, maxZones 18 | any |
| Scalping | BOS, CHoCH, FVG, Sweep | sensitivity `high` (lookback 2), fvgMinSizePct 0.03, maxZones 10 | 1m / 3m / 5m |
| Swing | BOS, CHoCH, OB Bull, OB Bear | sensitivity `low` (lookback 5), fvgMinSizePct 0.1, maxZones 8 | 1h / 4h / 1D |

Selecting a preset overwrites `toggles` and `advanced`. Switching to Custom keeps the last preset's state as a starting point.

---

## 6. Overlay Design System

All colors via HSL tokens already in `index.css`. Reserve new semantic tokens (add to `:root` and `.dark`):

- `--smc-bull` (green family)
- `--smc-bear` (red family)
- `--smc-neutral` (amber)
- `--smc-zone-opacity` (default `0.12`)
- `--smc-zone-border-opacity` (default `0.30`)

| Element | Fill | Border | Marker shape | Label |
|---|---|---|---|---|
| BOS bull | — | — | arrowUp at break candle, `aboveBar`, `--smc-bull` | `BOS ↑` |
| BOS bear | — | — | arrowDown at break candle, `belowBar`, `--smc-bear` | `BOS ↓` |
| CHoCH | — | — | circle, `--smc-neutral` | `CHoCH` |
| Sweep high | — | — | arrowDown at wick, `--smc-bear` | `Sweep` |
| Sweep low | — | — | arrowUp at wick, `--smc-bull` | `Sweep` |
| Equal H/L | — | dashed price line, `--smc-neutral` 60% | — | `EQH` / `EQL` |
| FVG bull | `--smc-bull / 0.12` | `--smc-bull / 0.30` | rectangle primitive | optional `FVG` text in top-left of zone (if `showLabels`) |
| FVG bear | `--smc-bear / 0.12` | `--smc-bear / 0.30` | rectangle primitive | `FVG` |
| OB bull | `--smc-bull / 0.16` | solid `--smc-bull / 0.45` | rectangle primitive | `OB` |
| OB bear | `--smc-bear / 0.16` | solid `--smc-bear / 0.45` | rectangle primitive | `OB` |
| Mitigated zone | 50% desaturated, opacity halved | dashed | — | strikethrough label |

Compact mode: hides text on markers, reduces zone border to 1 px and opacity to 0.08; FVG min height clamped so zones thinner than 4 px in screen space are skipped.

---

## 7. Settings Architecture

`SmcSettingsSheet` (push-up from Custom tab gear). Sections:

1. **Detection sensitivity**
   - BOS Sensitivity: segmented Low / Medium / High. Help text: "Low shows only the biggest moves. High shows more, smaller ones."
2. **FVG**
   - Minimum size (%): slider 0.01–0.50 step 0.01. Help text: "Hide tiny imbalances."
3. **Display**
   - Max zones on chart: slider 4–20.
   - Auto-clean old signals: toggle.
   - Show labels on chart: toggle.
   - Compact mode: toggle. Help: "Smaller markers, less clutter."
4. **Confirmation (Advanced)**
   - Multi-timeframe confirmation: toggle. Help: "Only show SMC signals also visible on the next higher timeframe." When on, detector runs a second pass on a coarser candle aggregation (`tf × 4`) and keeps signals present in both.

Each row has the same `[label]  [help text small muted]  [control]` rhythm.

---

## 8. Onboarding Flow

`SmcOnboardingSheet` (3 cards, swipeable + dots + Next):

1. **What is Smart Money?** "It's a way of reading the chart by spotting where big players likely acted."
2. **What you'll see.** Visual key: arrow = BOS/CHoCH, shaded box = FVG/Order Block, dot = liquidity sweep.
3. **You're in control.** "Start with Balanced. Switch to Custom anytime." CTA: `Show me`.

Persist `onboardingSeenAt`. Re-openable from Settings → "Replay intro".

---

## 9. Empty & Loading States (`SmcEmptyState`)

| Condition | Copy | Action |
|---|---|---|
| `candles.length < 30` | "Not enough chart data yet." | — |
| Detector ran, 0 results | "No SMC signals on this view. Try a higher timeframe or zoom out." | `Open Presets` |
| Candles still loading | inline shimmer in sheet header, chart shows existing skeleton | — |
| Detector threw | "Couldn't analyze this chart. Tap to retry." | retry button |

---

## 10. Performance

- Cap detection input to last 1,000 candles.
- Memoize per `(symbol, tf, len, lastTime, configHash)`.
- Throttle re-render on live candle updates to once per 500 ms (live tick updates the in-progress candle only; full re-detection only on candle close).
- Build markers array once per render; never call `setMarkers` inside a loop.
- Reuse rectangle primitive instances when zone count is stable; only `attachPrimitive` newly added ones, `detachPrimitive` removed ones — never wipe-and-recreate all zones.
- Lazy-load SMC bundle: `SmcBottomSheet` and `smcDetector` are dynamic-imported on first tap (`React.lazy` + `import()`).
- Static illustrations as inline SVG components, not network-fetched images.
- Telemetry: log p50/p95 detector time + render time to console in dev, to analytics in prod (sampled 5%).
- Fast-follow flag in code comment: move `runSmc` into a Web Worker if p95 > 50 ms on real devices.

---

## 11. Edge Cases

- Symbol or timeframe change → invalidate memo, clear primitives before re-render to avoid orphan zones.
- Very low-volatility series → equal-highs/lows would explode; cap at 6 EQH + 6 EQL.
- Gaps in data (weekends, holidays) → use index-based comparisons in detectors, not raw time deltas.
- Mitigated OB older than `maxZones` slot → removed.
- User toggles SMC off while sheet open → primitives + markers cleared immediately, toggle states preserved.
- Drawing tool active → SMC sheet does not steal focus; chart gestures still go to the drawing layer.
- Chart fullscreen → button still visible in the fullscreen toolbar; sheet renders above fullscreen z-index (200+).
- Theme switch (light↔dark) → tokens re-resolve; primitives re-read color from CSS vars on next render.
- Indicator overlay budget exceeded → SMC drops oldest zones first (never markers).

---

## 12. Analytics Events

Fire via existing `analytics.logEvent`:

- `smc_button_tap`
- `smc_onboarding_view` / `smc_onboarding_complete` `{ step }`
- `smc_preset_apply` `{ preset, symbol, tf }`
- `smc_custom_toggle` `{ concept, enabled }`
- `smc_settings_change` `{ key, value }`
- `smc_clear`
- `smc_signal_render` `{ counts: {bos,choch,fvg,sweep,ob} }` (sampled 10%)
- `smc_perf_slow` `{ ms, candles, configHash }` (only when > 50 ms)
- `smc_learn_card_open` `{ concept }`
- `smc_empty_state_view` `{ reason }`

---

## 13. Success Metrics

- **Adoption:** % DAU who tap SMC button at least once / week. Target: 35% by week 4.
- **Activation:** % SMC openers who apply a preset or toggle ≥1 concept. Target: 70%.
- **Engagement:** Avg SMC-enabled chart sessions per user per week. Target: 4+.
- **Education:** % new SMC users who open ≥1 Learn card. Target: 50%.
- **Retention:** % SMC users active in week 2 ÷ week 1. Target: 55%.
- **Conversion (credit/Pro upsell hooks future):** SMC users vs non-SMC 30-day Pro conversion lift. Target: +20% relative.
- **Quality:** `smc_perf_slow` rate < 2% of detections.

---

## 14. Beginner Copy (final wording)

| Concept | Primary label | One-liner |
|---|---|---|
| BOS | "Break of Structure" | "Price pushed past a recent important high or low." |
| CHoCH | "Trend Shift" *(sub: CHoCH)* | "The trend may be changing direction." |
| FVG | "Imbalance Zone" *(sub: FVG)* | "Price moved fast and skipped this area — it may come back." |
| Liquidity Sweep | "Stop Hunt" *(sub: Sweep)* | "Price spiked to grab stop-losses, then turned back." |
| Order Block | "Big Player Zone" *(sub: OB)* | "An area where large buyers or sellers likely acted." |
| Equal Highs/Lows | "Matching Highs / Lows" | "Multiple highs (or lows) sitting at almost the same price." |

Primary labels are what appears in the UI by default; ICT acronyms shown as muted subtitles so power users still recognize them.

---

## 15. Future Improvements (post-v1)

- Web Worker for detection on slow devices.
- Multi-timeframe stacked confluence view.
- Backtest integration: feed SMC events into `strategyEngine.ts` to score historical "structure trades".
- Alerts: fire `usePriceAlerts` style alerts on new BOS/CHoCH for watchlist symbols.
- AI Insight integration: surface latest SMC events to the existing observational AI panel as additional context.
- Shareable SMC snapshot via existing `shareAsset.ts`.
- Per-concept color customization.

---

## 16. Build Order for Lovable

1. `smcTypes.ts` + `smcDetector.ts` + unit tests (`src/test/smcDetector.test.ts`) on a fixture candle set.
2. `rectanglePrimitive.ts` (ISeriesPrimitive) + storybook-style demo route guarded behind a dev flag.
3. `smcStorage.ts` + `smcPresets.ts`.
4. `useSmcAnalysis` + `useSmcRenderer` hooks wired into existing chart container.
5. `SmcButton` in bottom toolbar.
6. `SmcBottomSheet` + Presets / Custom / Learn tabs.
7. `SmcSettingsSheet` + `SmcOnboardingSheet` + `SmcEmptyState`.
8. Analytics + perf logging.
9. QA pass on 1m/5m/1h/1D across BTCUSDT, RELIANCE.NS, AAPL, in both themes, both orientations.

This document is the complete v1 contract — no further clarification required to implement.

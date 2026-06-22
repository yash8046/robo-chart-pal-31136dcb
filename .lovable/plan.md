# Liquidity Sweep (Stop Hunt Detection) — Implementation Spec

Status: v1 build spec. Module inside the existing SMC system on the Charts page.
Audience: Lovable agent (build directly), reviewers from product/quant.

---

## 1. Feature Overview

**User-facing name:** Liquidity Sweep (Stop Hunt)
**Beginner subtitle:** "Spot the moment price grabs stop losses and reverses."
**Lives at:** Charts → Bottom Toolbar → SMC → Liquidity Sweep (sub-section of the SMC bottom sheet, not a new top-level entry).
**Purpose:** Show beginner-friendly, non-advisory markers where price likely hunted stops and reversed. Observational only — **never** prescribe buy/sell/long/short/enter/exit. Use BULLISH BIAS / BEARISH BIAS / NEUTRAL language consistent with the app's compliance memory.

**Coexists with** BOS, CHoCH, FVG, Order Blocks in the SMC overlay budget. Shares SMC's z-index layer, bottom-sheet shell, preset framework, and storage (`smcStorage.ts`).

---

## 2. Detection Logic

### 2.1 Module structure

- **New file:** `src/lib/liquiditySweepDetector.ts` — owns the public contract.
- **Re-exported from:** `src/lib/smcDetector.ts` so consumers import via the SMC central module.
- **Heavy lifting reused from:** `src/lib/smcSweepPipeline.ts` (existing scoring/clustering/crowding pipeline).
- **Single exported entry point:**
  ```
  detectLiquiditySweep(candles: OHLCV[], config: SweepConfig): SweepEvent[]
  ```
  Pure, synchronous, memoized by `(timeframe, length, first time, last time, config-hash)`.

### 2.2 Swing-point algorithm (authoritative)

Fractal pivot of width `N = lookbackPeriod` (default 3, range 2–10):

- `high[i]` is a **swing high** if it is strictly the maximum of `high[i-N..i+N]`.
- `low[i]` is a **swing low** if it is strictly the minimum of `low[i-N..i+N]`.
- A swing is **confirmed** only after `N` bars have closed past it (no look-ahead — index `i` is usable as a level only once the array contains index `i + N`).
- Computed **once per candle array** and reused across all three modes.

### 2.3 Sweep definition

A **bearish sweep** of swing high `H` at index `j`:
1. Some later candle `i` has `high[i] >= H * (1 + minSweepSizeBuffer)`.
2. Within `confirmationWindow` bars (`i ... i + W - 1`), one candle closes back below `H`.
3. The sweep candle's upper wick is ≥ 55% of its range (strong rejection).
4. `H` is then **retired** from the active pool (cannot fire again).

**Bullish sweep** mirrors this on swing lows.

### 2.4 Minimum sweep size

Configurable via `minSweepSize: { value, unit: 'atr' | 'pct' }`.
- Default: `{ value: 0.1, unit: 'atr' }` — wick must exceed the level by ≥ 0.1 × ATR(14).
- `'pct'` interprets value as a fraction of price (e.g. `0.001` = 0.1%).

### 2.5 Modes

| Mode | Lookback N | Confirmation window | Volume | Close-back required | Min confidence | Sensitivity → pipeline |
|---|---|---|---|---|---|---|
| Conservative | 5 | 1 bar | required | yes | 75 | `low` |
| Balanced (default) | 3 | 2 bars | optional | yes | 60 | `med` |
| Aggressive | 3 | 3 bars | optional | no (wick-only OK) | 50 | `high` |

These map to `SmcAdvanced.sweepSensitivity` and feed `runSweepPipeline` unchanged.

### 2.6 Scoring (0–100)

Provided by `smcSweepPipeline.scoreSweep`. Component breakdown surfaced to UI:
- **Depth** (15) — wick distance beyond level vs ATR.
- **Rejection** (20) — wick ratio + body-direction alignment.
- **Volume** (15) — sweep candle vs 20-bar volume SMA (baseline 7 if no volume).
- **Follow-through** (20) — next 3 bars' move in the expected direction vs 0.5 × ATR.
- **Structure context** (20) — bonus if a BOS/CHoCH in same direction fires within 5 bars after, or if sweep price aligns with EQH/EQL/FVG/OB edges.
- **MTF alignment** (10) — neutral (4) in v1; full HTF wiring in v2.

Tiers: **A** ≥ 90 · **B** ≥ 75 · **C** ≥ 60 · **D** below (filtered out).

### 2.7 Cluster + crowding

- Cluster sweeps of the same direction within timeframe-aware price tol + bar window.
- Promote C → B if a cluster has ≥ 3 members.
- Cap returned sweeps at `maxSignals` (default 10) split evenly between directions.

### 2.8 Public types

```ts
type SweepMode = 'conservative' | 'balanced' | 'aggressive';
type SweepDirectionFilter = 'bull' | 'bear' | 'both';

interface SweepConfig {
  mode?: SweepMode;
  lookbackPeriod?: number;            // 2..10, default 3
  minSweepSize?: { value: number; unit: 'atr' | 'pct' };
  confirmationWindow?: number;        // 1..3
  volumeConfirmation?: boolean;
  candleCloseConfirmation?: boolean;
  multiTimeframeConfirmation?: boolean; // v2
  autoHideOldSignals?: boolean;
  direction?: SweepDirectionFilter;
  maxSignals?: number;                // default 10
  minConfidence?: number;             // 0..100
  timeframe?: string;
}

// SweepEvent { id, kind: 'high'|'low', time, price, confidence, tier, factors, ... }
```

---

## 3. User Flow

```
Bottom Toolbar
  └─ SMC
      ├─ Presets ─── Conservative / Balanced / Aggressive
      │              (radio cards with one-line plain-language summary)
      └─ Custom  ─── per-feature panel (BOS · CHoCH · FVG · Sweep · OB)
                     └─ Liquidity Sweep sub-section:
                          • Lookback Period (slider 2–10)
                          • Minimum Sweep Size (ATR mult / %)
                          • Volume Confirmation (toggle)
                          • Candle Close Confirmation (toggle)
                          • Multi-Timeframe Confirmation (toggle, "v2 soon" badge)
                          • Auto Hide Old Signals (toggle)
                          • Direction (Bull / Bear / Both segmented)
                          • Maximum Signals (slider 1–40, default 10)
                          • Compact Mode (toggle)
```

UI extends existing `SmcBottomSheet.tsx` and `SmcSettingsSheet.tsx`. **Do not** add a new top-level toolbar button.

---

## 4. Chart Overlay Design

All rendering goes through **lightweight-charts** primitives. **No HTML overlays** — they desync on pan/zoom.

### 4.1 Sweep markers — via `series.setMarkers([...])`

| Type | Shape | Position | Color (semantic token) | Text |
|---|---|---|---|---|
| Bullish sweep (low wick) | `arrowUp` | `belowBar` at sweep candle | `--smc-sweep-bull` (default `hsl(142 76% 45%)`) | `SW ↑ B` (tier letter) |
| Bearish sweep (high wick) | `arrowDown` | `aboveBar` at sweep candle | `--smc-sweep-bear` (default `hsl(0 76% 55%)`) | `SW ↓ B` |

Marker `size: 1` on mobile (default 1 in library = ~14px — adequate for 44px touch target with hit-test padding).

### 4.2 Entry / reversal zone — `RectanglePrimitive`

Reuse `src/lib/chartPrimitives/rectanglePrimitive.ts` (already used for FVG/OB). For each sweep, attach one rectangle anchored to candle time/price:

- **Bullish sweep zone:** `priceBottom = sweep.price` (wick low), `priceTop = sweep candle close`. `startTime = sweep.time`, `endTime = sweep.time + 5 × tfSeconds` (extends 5 bars forward).
- **Bearish sweep zone:** `priceBottom = sweep candle close`, `priceTop = sweep.price`.
- Fill opacity by tier: A = 28%, B = 18%, C = 10%. Stroke matches marker color; dashed for tier C.
- Optional label (when `showLabels`): `"Sweep • B • 78%"`.

### 4.3 Z-order

Sweep rectangles render at SMC `'normal'` zOrder. Markers always render above rectangles (library default). Other SMC features render in order: FVG (bottom) → OB → Sweep zones → Sweep markers → BOS/CHoCH lines (top).

### 4.4 Mobile cleanliness

- Hide tier C if total visible sweeps > 6.
- Auto Hide Old: only render sweeps within the last 200 bars of the visible array.
- Compact Mode: hide labels, halve fill opacity, shrink markers to `size: 0`.

---

## 5. Signal Card

Triggered by tapping a marker (lightweight-charts `subscribeCrosshairMove` + hit-test against marker time/price within `tolerancePx = 18`). Renders as a bottom sheet (reuse `AppSelect` sheet pattern from design system).

**Layout (top to bottom):**

1. **Header:** `Bullish Sweep` or `Bearish Sweep` chip · tier badge (A/B/C) · `confidence%` ring (color-coded green ≥75 / amber 60-74 / grey <60).
2. **Why detected** (plain language, generated from `factors`):
   - Bullish example: *"Price dipped below the recent low (₹2,341) by 0.18 × ATR, then closed back above it with a strong lower wick. Volume was 1.4× the 20-bar average. Likely stop-loss sweep."*
   - Bearish example: *"Price poked above the recent high and rejected with a long upper wick before closing back inside the range."*
3. **Bias label:** `BULLISH BIAS` / `BEARISH BIAS` (never "Buy" / "Sell" — compliance).
4. **Factor breakdown** (horizontal bars, label + 0–max scale):
   `Depth · Rejection · Volume · Follow-through · Structure · MTF`
5. **Risk note:** `Low / Medium / High` derived from confidence (≥80 Low, 60–79 Medium, <60 High). Tagged "AI Insight • Observational".
6. **Learn link:** "What is a stop hunt?" opens Learn drawer (section 6).
7. **Footer disclaimer:** *"For education only. Not investment advice."*

No buy/sell button. No targets, no stop-loss numbers, no profit claims.

---

## 6. Learn Section

Reuse `tradingEducation.ts` content registry. Add 6 cards under namespace `liquidity-sweep`:

| ID | Title | One-line teaser |
|---|---|---|
| `what-is-liquidity` | What is liquidity? | Why some price levels attract a lot of orders. |
| `what-is-stop-hunt` | What is a stop hunt? | How big players trigger stops to fuel their entries. |
| `bullish-sweep` | Bullish sweep | When a fake breakdown becomes the real bottom. |
| `bearish-sweep` | Bearish sweep | When a fake breakout becomes the real top. |
| `common-mistakes` | Common mistakes | Why every wick isn't a stop hunt. |
| `pro-usage` | How pros use sweeps | Combining sweeps with structure (BOS / CHoCH). |

Each card ≤ 180 words, no ICT jargon without definition, ends with a 2-line **"Try it"** prompt that doesn't recommend a trade.

Surface: SMC bottom sheet → "Learn" tab → Liquidity Sweep group. Also linked from Signal Card.

---

## 7. Alert System

Reuse `usePriceAlerts` + push pipeline (`pushNotifications.ts`). Add alert kinds:

| Kind | Trigger | Default channel |
|---|---|---|
| `sweep_bull` | New bullish sweep, tier ≥ B | push + in-app |
| `sweep_bear` | New bearish sweep, tier ≥ B | push + in-app |
| `sweep_high_conf` | Any sweep with confidence ≥ 90 | push + in-app |
| `sweep_mtf` | v2 only — sweep aligned with HTF bias | push + in-app |

Behaviour:
- Cooldown 5 min per `(symbol, timeframe, kind)`.
- Quiet hours respected (existing user setting).
- Notification copy: `"⚡ Stop Hunt on RELIANCE (15m) — Bullish bias, 82% confidence"` then body `"Tap to view chart"`.
- Deep link: `algoinsight://charts?symbol=...&tf=...&focusSweepId=...`.

---

## 8. Settings Architecture

Persisted in existing `smcStorage.ts` under `SmcSettings.advanced` (no new storage layer). Per-symbol/timeframe profiles use existing `SmcProfile` mechanism.

| Setting | Type | Default | Plain explanation |
|---|---|---|---|
| Sensitivity | low/med/high | med | Higher = more signals, lower quality. |
| Confirmation Strength | preset | Balanced | Conservative = fewer, stronger; Aggressive = more, faster. |
| Volume Confirmation | toggle | off (on for Conservative) | Require above-average volume. |
| Multi-Timeframe Analysis | toggle | off | (Coming v2) Confirm with higher timeframe. |
| Maximum Signals Displayed | 1–40 | 10 | Caps clutter on the chart. |
| Compact Mode | toggle | off | Hides labels, shrinks markers. |
| Auto Hide Old Signals | toggle | on | Drops sweeps older than 200 bars. |

---

## 9. Performance Optimization

- **Synchronous, client-side**, ≤1,000-candle ceiling (matches existing engines). No new fetches.
- **Memoization** in `liquiditySweepDetector.ts`: LRU of 24 entries keyed by `(timeframe, length, first/last time, config hash)`.
- **Cleared** on logout (`clearLiquiditySweepCache()`).
- **Detection budget:** ≤15 ms on 1,000 bars (mid-range Android). If profiling later shows worst-case >50 ms, migrate to `src/workers/backtest.worker.ts`-style worker (v2 only — don't block v1).
- **Render:** rectangles + markers updated only when `sweeps` array identity changes. Use `useMemo` on the consuming hook (`useSmcAnalysis.ts`).
- **No DOM overlays.** Anything that depends on price/time uses `RectanglePrimitive` or `setMarkers`.

---

## 10. Empty States

| State | UI |
|---|---|
| No sweeps detected | Card inside SMC sheet: *"No stop hunts spotted in the visible range. Try a longer timeframe or 'Aggressive' mode."* + Learn link. |
| Not enough data | *"Need at least N×2 + 2 candles (current: X) to detect sweeps."* |
| Loading | Skeleton chip + spinner on the SMC toggle for 200 ms max (detection should finish before this elapses; skeleton hides on result). |

---

## 11. Analytics Events

Add to `productAnalytics.ts`:

| Event | Properties |
|---|---|
| `sweep_detected` | symbol, timeframe, kind, tier, confidence, mode |
| `sweep_card_opened` | symbol, timeframe, sweepId, tier, confidence |
| `sweep_alert_clicked` | symbol, timeframe, sweepId, kind |
| `sweep_paper_trade_opened` | symbol, timeframe, sweepId (when user opens Simulate from the card) |
| `sweep_learn_viewed` | cardId |
| `sweep_settings_changed` | field, oldValue, newValue |

---

## 12. Success Metrics

- **Adoption:** % of Charts sessions enabling Liquidity Sweep (target 25% by day 30).
- **Engagement:** sweep cards opened per active user per week (target ≥ 3).
- **Retention:** d7 retention delta between users who enable Sweep vs. those who don't (target +5 pp).
- **Learning:** % of card openers who view a Learn link (target ≥ 30%).
- **Quality signal:** confidence histogram + tier distribution (manual review weekly).

---

## 13. Edge Cases

1. **First N or last N candles** — no swings (no look-ahead). Detector returns empty rather than throwing.
2. **Doji-only ranges** — `range = 0` candles skipped to avoid div-by-zero (existing pipeline already does this).
3. **Gap opens** crossing a swing without an intraday wick — counted only if `candleCloseConfirmation` allows the gap candle's close to re-enter.
4. **Same swing swept twice** — second occurrence ignored (swing retired).
5. **Pre-market / post-market with sparse volume** — `volumeConfirmation` reverts to baseline `7/15` when `volume` field missing.
6. **Symbol/timeframe switch** — cache key changes naturally (candle array identity differs).
7. **Provisional sweeps** at the right edge (not enough follow-through bars) require confidence ≥ max(70, minConfidence) — already enforced in pipeline.
8. **Theme switch** — colors come from CSS tokens; primitive reads them on each draw.

---

## 14. Future Enhancements (v2+)

- True MTF: pull HTF candles (e.g. user is on 15m → fetch 1H) and compute `mtf` factor properly.
- Web worker migration if profiling demands.
- Backtest mode: replay sweeps bar-by-bar with `SimulationEngine` for educational "what would have happened" cards.
- Sweep → Pattern combo cards (sweep + bullish engulfing, sweep + FVG fill).
- Push-only "watch this level" alert that fires when price approaches an unswept swing.

---

## 15. Build Checklist (for Lovable)

- [x] `src/lib/liquiditySweepDetector.ts` created with `detectLiquiditySweep`, `resolveSweepConfig`, `clearLiquiditySweepCache`.
- [x] Re-exported from `src/lib/smcDetector.ts`.
- [ ] Wire sub-section into `SmcBottomSheet.tsx` (Presets + Custom).
- [ ] Wire sub-section into `SmcSettingsSheet.tsx` (full custom panel).
- [ ] Extend `useSmcAnalysis.ts` to memoize via the new cache key and surface tier/confidence to the chart layers.
- [ ] Add Sweep rectangle rendering in `smcRenderer.ts` using `RectanglePrimitive`.
- [ ] Add Sweep markers via `setMarkers` on the candlestick series in `TradingChart.tsx` / `CryptoChart.tsx`.
- [ ] Add 6 Learn cards in `tradingEducation.ts` under `liquidity-sweep` namespace.
- [ ] Add alert kinds + push copy.
- [ ] Add analytics events.
- [ ] QA on 1m / 15m / 1H / 1D across NIFTY 50, AAPL, BTCUSDT.

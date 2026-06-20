
# Liquidity Sweep Redesign — Production-Grade Specification

Goal: replace the current "every wick gets a label" behavior with an institutional-grade, scored, clustered, and adaptively-rendered sweep system. Output must look like TradingView at rest, not a debug overlay. All copy stays observational (BULLISH / BEARISH BIAS) — never buy/sell.

---

## 1. Pipeline Overview

```
candles ─► Raw Detector ─► Score (0-100) ─► Consolidation Filter
                                            │
                                            ▼
                                    Cluster Merger
                                            │
                                            ▼
                                Tier Assignment (A/B/C/D)
                                            │
                                            ▼
                            Crowding Controller (target counts)
                                            │
                                            ▼
                          Overlap Resolver + Adaptive Labels
                                            │
                                            ▼
                                    Renderer (markers)
```

Every stage is pure and memoized on `(symbol, timeframe, lastCandleTime, settingsHash)`. Only the last stage touches the chart.

---

## 2. Raw Detection (tightened)

Replace today's "wick beyond level + close back inside" with a stricter base condition:

1. Identify swing highs/lows using `lookback = swingLookback(sensitivity)` — Low 6, Med 4, High 3 (one notch stricter than current).
2. For a candidate sweep candle `c` against swing `s`:
   - **Bear sweep (sweep of high `s`)**: `c.high > s.price * (1 + buffer)` AND `c.close < s.price` AND `(c.high - max(c.open,c.close)) >= 0.55 * (c.high - c.low)` (upper wick is the dominant part).
   - **Bull sweep (sweep of low `s`)**: mirror.
3. Buffer by sensitivity: Low 0.05% / Med 0.03% / High 0.015%.
4. Reject if the swing `s` is older than `maxAgeBars` (Med = 80 bars, Low = 150, High = 50). Old highs/lows are stale liquidity.
5. Reject if the same swing was already swept by an earlier candle (one sweep per swing).

This single change eliminates ~60% of today's noise before scoring.

---

## 3. Sweep Scoring Engine (0–100)

Per-sweep `confidence` is computed once and cached on the sweep object. Score = Σ weighted factors, clamped 0..100.

### 3.1 Factor weights

| Factor | Weight | Description |
|---|---|---|
| Sweep Depth | 15 | Wick distance beyond swing relative to recent ATR |
| Rejection Strength | 20 | How decisively the candle reversed (wick vs body) |
| Volume Confirmation | 15 | Volume vs 20-bar moving average |
| Follow-Through | 20 | Next 1–3 candles confirm reversal |
| Structure Context | 20 | Sweep aligns with BOS / CHoCH that follows |
| MTF Alignment | 10 | Higher-timeframe bias agrees |

Total max = 100.

### 3.2 Per-factor formulas

Let `ATR = ATR(14)` at sweep candle, `R = c.high - c.low`, `body = |c.close - c.open|`.

**Depth (0–15)**
```
depthRatio = (wickBeyond) / ATR
  bull sweep: wickBeyond = s.price - c.low
  bear sweep: wickBeyond = c.high - s.price
score = clamp(depthRatio / 0.6, 0, 1) * 15
```
Caps at 100% credit when wick goes ≥ 0.6×ATR beyond the level.

**Rejection Strength (0–20)**
```
oppositeWick = (bull) c.close - c.low : c.high - c.close      // closing-side wick is short
sweepWick    = (bull) c.open or c.close - c.low (the wick beyond) : c.high - max(open,close)
rejectRatio  = sweepWick / R                                  // 0..1
bodyDir      = (bull && c.close > c.open) || (bear && c.close < c.open) ? 1 : 0.5
score = clamp((rejectRatio - 0.4) / 0.4, 0, 1) * 20 * bodyDir
```
Needs at least 40% of the candle range to be the sweep wick; full credit at 80%.

**Volume Confirmation (0–15)**
```
vRatio = c.volume / avgVolume(20)         // skip if volume unavailable → award 7 baseline
score  = clamp((vRatio - 1.0) / 1.0, 0, 1) * 15
```
Full credit at 2× average volume.

**Follow-Through (0–20)**
```
look at next N candles (N = 3 on TF ≤ 15m, else 2)
movePct = (bull) (highestHigh[next N] - c.close) / c.close
         (bear) (c.close - lowestLow[next N]) / c.close
score   = clamp(movePct / (0.5 * ATR/price), 0, 1) * 20
```
If sweep is on the **live, unconfirmed** bar, follow-through defaults to 8 (provisional) and is recomputed when next bar closes.

**Structure Context (0–20)**
```
if a BOS in same direction prints within next 5 bars: +20
elif a CHoCH in same direction within next 5 bars: +15
elif sweep occurs at an Equal-Highs/Lows cluster: +10
elif sweep at a known OB or FVG edge (±0.2 ATR): +8
else 0
```

**MTF Alignment (0–10)**
```
htf = next higher TF (1m→5m, 5m→15m, 15m→1h, 1h→4h, 4h→1D, 1D→1W)
htfBias = direction of most recent BOS on htf
if sweep direction agrees with htfBias: +10
elif no clear htfBias: +4
else 0
```
HTF lookup must be cached (one fetch per session per symbol+htf) so scoring stays O(1).

### 3.3 Tier mapping

| Tier | Score | Rule |
|---|---|---|
| **A** | 90–100 | Institutional. Always render. Full label, bold marker. |
| **B** | 75–89 | Strong. Render unless slot budget exhausted. Standard label. |
| **C** | 60–74 | Moderate. Render only when chart isn't crowded (see §6). Icon-only label. |
| **D** | < 60 | Hide by default. Available via "Show all" debug toggle in Expert tier. |

Default minimum on Balanced preset: **score ≥ 60** (i.e. C and above before crowding controller). Live/provisional sweeps must reach **≥ 70** to render until confirmed.

---

## 4. Cluster Merger

Goal: collapse sweeps that target the same liquidity pool.

### 4.1 Cluster keys

Two sweeps are in the same cluster if **all three** hold:

- Same direction (both bull or both bear).
- Price proximity: `|p1 - p2| / refPrice ≤ priceTol`
  - priceTol by TF: 1m–5m = 0.10%, 15m–1h = 0.20%, 4h–1D = 0.35%, 1W = 0.50%.
  - OR price distance ≤ `0.35 × ATR(14)` at the later sweep, whichever is larger.
- Time proximity: within `N` bars
  - N by TF: 1m = 8, 5m = 6, 15m = 5, 1h = 4, 4h = 3, 1D = 3, 1W = 2.

### 4.2 Merge behavior

Within a cluster:

1. Keep the sweep with the highest `confidence` as the **representative**.
2. The representative inherits a `clusterCount` and `clusterMaxPrice/MinPrice` for the tooltip ("3 sweeps merged at this pool").
3. All others are dropped from render output but remain in raw data for analytics.
4. If the representative is Tier C and `clusterCount ≥ 3`, promote it one tier (C → B) — repeated raids on the same pool increase significance.
5. Mark `clusterRepresentative = true` so the renderer can draw a small "×N" badge next to the marker when `clusterCount > 1`.

---

## 5. Consolidation Filter (range vs trend)

Sideways markets generate the most fake sweeps. Compute a **regime score** per bar:

```
recent = last 50 candles
range  = max(high) - min(low)
expectedTrendRange = ATR(14) * 12
trendiness = clamp(range / expectedTrendRange, 0, 2)   // 0 = pure range, 1 = neutral, 2 = strong trend

ADX(14) bucket: < 18 = range, 18–25 = neutral, > 25 = trend
EMA20 slope over 20 bars normalized by price: |slope| < 0.05% per bar = flat

regime =
  'range'   if trendiness < 0.6 AND adx < 18
  'trend'   if trendiness > 1.2 OR adx > 25
  'neutral' otherwise
```

### 5.1 Regime effects on sweep pipeline

| Regime | Effect |
|---|---|
| **range** | Raise min confidence to **75** (B+). Halve `maxAgeBars`. Increase price tol in cluster merger by 1.5×. Skip sweeps whose follow-through factor < 10. |
| **neutral** | Default thresholds (min 60). |
| **trend** | Lower min confidence to **55** for sweeps aligned with trend; keep 70 for counter-trend. Counter-trend sweeps must have Structure Context > 10. |

This is the single biggest lever to silence noisy choppy charts.

---

## 6. Crowding Controller (per-viewport budget)

Targets for **Balanced preset** (matches user's brief):

| Signal | Max global | Max per direction | Hard cap (cluster post-merge) |
|---|---|---|---|
| Sweeps | **10** | **5 bull / 5 bear** | Never exceed 12 raw post-merge |
| BOS | 10 | — | |
| CHoCH | 8 | — | |
| FVG | 6 | 3 / 3 | |
| Order Blocks | 6 | 3 / 3 | |

### 6.1 Selection algorithm (deterministic)

1. After clustering, sort sweeps by `confidence` desc, tiebreak by `time` desc (newest wins).
2. Greedy fill bull bucket up to 5 and bear bucket up to 5, **always taking Tier A first**, then B, then C.
3. If both buckets full and Tier A sweeps remain unplaced, evict the lowest-confidence already-placed sweep in the same direction.
4. If chart is crowded (see 6.2), drop Tier C entirely.
5. Final list trimmed to global max 10.

### 6.2 "Crowded" definition

Chart is crowded if any of:
- Total visible markers on screen (BOS + CHoCH + Sweep) > 14.
- Visible bar count < 40 (zoomed-in tight view) AND any two markers fall within 2 px on the time axis.
- Device class = mobile AND total sweeps in current viewport ≥ 6.

When crowded, hide Tier C; if still crowded, demote Tier B labels to icon-only.

### 6.3 Viewport awareness

The controller subscribes to chart visibleLogicalRange changes (debounced 150 ms). Off-screen sweeps are not removed from data — they're set to `rendered: false` so panning back doesn't recompute the entire pipeline.

---

## 7. Adaptive Label System

Replace the static "Sweep" text with three label modes driven by **bars-per-pixel**:

```
bpp = visibleBars / chartWidthPx

zoom level:
  bpp > 0.25   →  far    (each bar < 4px)
  bpp 0.10-0.25 → mid
  bpp < 0.10   →  near
```

| Zoom | Tier A | Tier B | Tier C |
|---|---|---|---|
| **far** | small dot + tier-color glow, no text | dot only | hidden |
| **mid** | "LS" tag (2 chars) | "LS" tag | icon only (no text) |
| **near** | "Bull Sweep ★" / "Bear Sweep ★" | "Bull Sweep" / "Bear Sweep" | "LS" |

Star symbol denotes Tier A. Cluster badge "×N" appended when `clusterCount > 1` at mid+ zoom only.

### 7.1 Marker styling

- **Bull sweep**: upward chevron `▲` at the low wick, color = `--smc-sweep-bull` (default green). Tier A uses filled with thin glow; B filled; C outlined.
- **Bear sweep**: downward chevron `▼` at the high wick, color = `--smc-sweep-bear` (default red).
- Marker base size: 8 px (A), 7 px (B), 6 px (C). Devicepixel-snapped.
- Glow only on Tier A and only at near zoom: `box-shadow 0 0 6px rgba(color, 0.35)`.

### 7.2 Tap interaction

Tap a marker → opens a compact card:
```
BULLISH SWEEP · Tier A · Confidence 92
Price: ₹2,845.10  •  3 sweeps merged
Volume 2.1× avg • Follow-through +0.4%
Structure: BOS confirmed within 2 bars

Observational only — not advice.
```

---

## 8. Overlap Prevention

After the label system picks text, run an **anti-collision pass**:

### 8.1 Bounding box pass

1. Project each marker to screen pixels: `{x, y, w, h}` using measured label text width.
2. Build an R-tree (or simple sorted-by-x array) over current viewport markers.
3. For each pair with intersecting boxes (with 4 px padding):
   - If same direction & price band: keep the higher tier; demote the loser one zoom level (e.g. "Bull Sweep" → "LS").
   - If still overlapping after demotion: vertically offset the lower-confidence marker by `12 px × signum(direction)` (away from candle body).
   - If still overlapping: hide the lower-confidence marker entirely for this viewport.

### 8.2 Same-bar resolution

When multiple sweeps land on the same candle time:
- Keep only the highest-confidence per direction.
- If both directions present, render them stacked (bull below bar, bear above bar) with no horizontal nudge.

### 8.3 Adjacent-bar smoothing

If two sweeps of the same direction are within 2 px on the time axis at current zoom, merge into a single representative (highest confidence) regardless of cluster rules. This is a render-only merge — analytics keeps both.

### 8.4 Debounce

Run the collision pass on:
- new sweep batch from detector
- viewport scale/translate change (debounced 100 ms)
- device rotation / chart resize

Never on every frame.

---

## 9. Rendering Rules

1. All sweep visuals use a single `SeriesMarkers` instance — never one marker per primitive (cost).
2. Hidden sweeps are kept in the data layer but excluded from the marker array. Re-render uses `setMarkers([...])` (idempotent).
3. Tier color tokens (design system, no hard-coded hex):
   - `--smc-sweep-bull` / `--smc-sweep-bear`
   - `--smc-sweep-bull-strong` / `--smc-sweep-bear-strong` for Tier A glow
4. When `visualCompactLabels` is on (Beginner/Scalping presets), the system forces zoom level = "far" labeling regardless of bpp.
5. When `simplifiedRendering` is on, drop glows and use solid fills only.
6. Markers must never render outside the price axis bounds — clamp Y.

---

## 10. Balanced Preset — Final Defaults

```
sweep.enabled            : true
sweep.sensitivity        : med            (lookback 4)
sweep.buffer             : 0.03%
sweep.minSizePct         : 0.05%
sweep.rejection          : true (≥40% wick ratio enforced in detector)
sweep.volume             : false (used in scoring, not required)
sweep.multiCandle        : false (follow-through used in scoring instead)
sweep.maxAgeBars         : 80
sweep.showBull           : true
sweep.showBear           : true

sweep.minConfidence      : 60     (Tier C floor)
sweep.minConfidenceRange : 75     (when regime=range)
sweep.maxTotal           : 10
sweep.maxPerDirection    : 5
sweep.tierA              : 90
sweep.tierB              : 75
sweep.tierC              : 60

cluster.priceTolPct      : 0.20% (15m–1h)  — see §4.1 table for other TFs
cluster.barWindow        : 5 (15m–1h)      — see §4.1 table
cluster.promoteAtCount   : 3

regime.window            : 50 bars
regime.adxThreshRange    : 18
regime.adxThreshTrend    : 25

label.compactZoomFar     : "LS"
label.compactZoomMid     : "LS"
label.compactZoomNear    : "Bull Sweep" / "Bear Sweep"
label.starOnTierA        : true
label.clusterBadge       : "×N" when N>1

overlap.paddingPx        : 4
overlap.offsetPx         : 12
overlap.adjacentTimePx   : 2
```

Other categories (unchanged from approved spec): BOS 10 / CHoCH 8 / FVG 6 / OB 6, with the same tiered-render and crowding rules ported where applicable.

---

## 11. Performance Budget

| Stage | Target cost | Strategy |
|---|---|---|
| Raw detection | ≤ 4 ms on 1000 bars | Single pass, swing index pre-sorted |
| Scoring | ≤ 2 ms per 50 sweeps | Cache ATR(14), avgVolume(20), HTF bias per session |
| Clustering | ≤ 1 ms | Sort by time + linear scan within window |
| Regime calc | ≤ 1 ms | Incremental ATR/ADX/EMA (already in indicators lib) |
| Crowding + overlap | ≤ 2 ms | R-tree only when sweeps > 12 visible |
| Total per recompute | ≤ 10 ms | — |

Caching:
- Scores keyed by `${symbol}|${tf}|${sweepId}|${settingsHash}`.
- Score cache invalidated only when settings change or candle at sweep time is updated (rare).
- HTF bias cached per `${symbol}|${htf}` for 60 s.
- Web Worker offload when total candles > 600 (project rule).
- Throttle full pipeline to **once per 250 ms** while user is panning/zooming; only run collision pass during gestures.
- Battery Saver mode: pipeline runs only on bar close.

---

## 12. Before vs After (Balanced, 1h chart, 500 bars)

| Metric | Before | After |
|---|---|---|
| Raw sweeps detected | ~140 | ~55 (stricter detector + max age) |
| After consolidation filter | ~140 | ~38 (range bars filtered) |
| After clustering | ~70 | ~14 |
| Rendered on chart | ~70 | **≤ 10** (≤5 bull, ≤5 bear) |
| Tier A visible | mixed in with noise | always shown, clearly highlighted |
| Label collisions | frequent overlap | none (overlap resolver) |
| User reaction | "what am I looking at" | "these are the important liquidity events" |

---

## 13. Acceptance Checklist

1. Balanced preset never renders more than 10 sweep markers, never more than 5 per direction.
2. Every rendered sweep has `confidence ≥ 60` (or ≥ 75 in range regime).
3. Clusters of ≥ 2 sweeps render as one marker with "×N" badge.
4. Label text adapts to zoom level (far/mid/near).
5. No two markers overlap at any zoom; collision pass demotes or hides losers.
6. Tier A sweeps are visually distinct (glow + star).
7. Tap on a marker reveals a card with score, factors, cluster info, and observational disclaimer.
8. Pipeline recompute ≤ 10 ms on a 1000-bar chart; cached score reuse on viewport changes.
9. Battery Saver and Simplified Rendering modes respected.
10. Copy contains no buy/sell/enter/exit/target/stop-loss language.

This specification is complete and implementation-ready.

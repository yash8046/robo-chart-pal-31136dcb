# Volume Profile — Production Spec for Algo Insight

## 1. Executive Summary

Volume Profile (VP) is a horizontal histogram of traded volume per price level, rendered as a canvas overlay on the lightweight-charts main pane. Because Algo Insight only has OHLCV (no L2, no ticks), **per-candle volume is estimated via a triangular close-weighted distribution** and labelled `ⓘ approximated from candle data` in the UI. True TPO and tick-accurate POC are explicitly out of scope until a tick-data vendor is added (Phase 3).

Four VP types ship: **Fixed Range, Visible Range, Session, Auto-Anchored**. MVP = Visible Range + Session. Pro (credit-gated) = Fixed Range + Auto-Anchored + multi-profile overlays.

VP is a **separate "Volume Analysis" module** at the bottom toolbar — not folded into Indicators or SMC — but it reuses the swing-point utility from `liquiditySweepDetector.ts`, the session-boundary helpers from `chartTime.ts` already consumed by `anchoredVwap.ts`, and `calcATR` from `technicalIndicators.ts` (inheriting its known Wilder-smoothing bug; not fixed here).

## 2. Product Design — MVP vs Pro

| Feature | Tier | Notes |
|---|---|---|
| Visible Range VP | MVP / Free | Recomputes on pan/zoom (debounced) |
| Session VP (current session) | MVP / Free | Reuses `todayMarketSessionUtcSec` |
| Fixed Range VP (drag to select) | Pro | Costs 1 credit per profile, max 3 active |
| Auto-Anchored VP (swing high/low) | Pro | Reuses `findLastSwingIndex` |
| POC / VAH / VAL lines | MVP | |
| HVN / LVN markers | Pro | |
| Developing POC (intrasession) | Phase 2 | Needs higher-TF candle storage |
| True TPO / tick POC | Phase 3 | Requires tick vendor |

**TradingView parity:** matches their Fixed/Visible/Session/Anchored types and POC/VAH/VAL/HVN/LVN outputs. Diverges on: no developing VA in MVP, no split buy/sell volume (cannot infer from OHLCV — would be a lie), ATR-relative bin sizing instead of TV's raw row count.

## 3. Volume Profile Types

### 3.1 Fixed Range (Pro)
- **Workflow:** tap toolbar → "Fixed Range" → two-handle range selector appears spanning visible window → drag left/right handles along time axis → tap ✓ to commit.
- **Mobile:** 44px circular handles at top of chart with vertical guide lines; long-press handle to fine-adjust with ±1 candle buttons.
- **Tech:** stores `{startTime, endTime}` in `localStorage` per symbol (key `algo.vp.fixed.v1.<symbol>`), max 3 instances.

### 3.2 Visible Range (MVP)
- **Workflow:** tap toolbar → "Visible Range" → toggle on. Profile recomputes whenever the visible logical range changes.
- **Mobile:** no handles. Subscribe to `chart.timeScale().subscribeVisibleLogicalRangeChange`, debounce 120ms, throttle recompute via `requestIdleCallback` fallback to `requestAnimationFrame`.

### 3.3 Session VP (MVP)
- **Workflow:** tap "Session" → choose Today / Yesterday / Last N sessions (1/3/5).
- **Boundary:** for IN/US, reuse `todayMarketSessionUtcSec(region)`; for CRYPTO, 00:00 UTC. Pre/post-market excluded (matches Yahoo `includePrePost=false`).
- **Mobile:** bottom sheet identical shell to AVWAP anchor sheet, different content.

### 3.4 Auto-Anchored (Pro)
- **Workflow:** tap "Auto-Anchored" → choose anchor: Last Swing High / Last Swing Low / Last Trend Change.
- **Reuse:** `findLastSwingIndex(candles, 'high'|'low', 3)` from `anchoredVwap.ts` (which itself wraps `detectStrictSwings` from `smcSweepPipeline.ts`). Extension needed: also return the bar-index range, not just price — add `{index, time, price, kind}` (already returned, no change).
- **End anchor:** current last candle (open profile) or next opposite-kind swing (closed profile) — user toggle.

## 4. Calculations

### 4.1 Per-candle volume distribution — triangular close-weighted

For candle `c` with `O, H, L, C, V` and bin width `w`, distribute `V` across bins overlapping `[L, H]`:

```
weight(p) for p in [L, H]:
  // close-weighted triangle, peak at C, tapering linearly to L and H
  if p <= C:  raw = (p - L) / max(C - L, ε)
  else:       raw = (H - p) / max(H - C, ε)
  // ε = (H-L) * 1e-6 guards a doji
return raw

For each bin [b_lo, b_hi] overlapping [L, H]:
  mid = (max(b_lo, L) + min(b_hi, H)) / 2
  w_i = weight(mid) * (overlap_width / (H - L))
sum_w = Σ w_i
volume_bin_i = V * (w_i / sum_w)
```

Justification: empirically intrabar volume clusters near the close (and somewhat the open). Uniform distribution is a worse approximation; OHLC4 collapses all volume to one bin, destroying VP shape. **This is an approximation, not tick-accurate** — user-visible disclaimer required.

Edge cases:
- `H == L` (doji): assign all `V` to the single bin containing `C`.
- `V == 0`: skip candle (no synthetic volume).

### 4.2 ATR-relative bin width

```
atr = calcATR(candles_in_range, 14)        // inherits known Wilder bug
binWidth = atr / sensitivity                // Fine=20, Normal=10, Coarse=5
priceMin = min(L over range)
priceMax = max(H over range)
numBins  = ceil((priceMax - priceMin) / binWidth)   // capped at 240 for perf
```

If `numBins > 240`, scale `binWidth *= numBins / 240`. The settings sheet shows `numBins` as a read-only derived value.

### 4.3 POC, VAH, VAL, Value Area %

```
totalVol = Σ bin.volume
pocIdx   = argmax(bin.volume)
target   = totalVol * (valueAreaPct / 100)   // default 70%
acc      = bins[pocIdx].volume
lo = hi  = pocIdx
while acc < target:
  up   = bins[hi+1]?.volume ?? -1
  down = bins[lo-1]?.volume ?? -1
  if up >= down: hi++; acc += up
  else:          lo--; acc += down
VAH = bins[hi].priceHigh
VAL = bins[lo].priceLow
POC = bins[pocIdx].priceMid
```

### 4.4 HVN / LVN

Sliding window of 5 bins; a bin is HVN if its volume is a local max **and** > 1.5× window-median; LVN if local min **and** < 0.5× window-median. Suppress within ±2 bins of POC to avoid clutter.

## 5. Lightweight-charts Integration

- **Primitive:** new `src/lib/chartPrimitives/volumeProfilePrimitive.ts` implementing `ISeriesPrimitive<Time>`, mirroring `rectanglePrimitive.ts`. Renders to bitmap canvas via `target.useBitmapCoordinateSpace`. NOT HTML divs.
- **Bars:** drawn from the right edge inward (configurable: left/right/symmetric). Bar length = `(bin.volume / maxBinVolume) * profileWidthPx`. Default `profileWidthPx = 28% of chart width` clamped `[80, 240]`.
- **POC line:** dashed horizontal, color `hsl(38 92% 58%)`.
- **VAH/VAL:** thin dotted lines, value area bins drawn at 1.0 alpha, outside-VA bins at 0.35.
- **Theme:** colors pulled from CSS vars `--vp-bin`, `--vp-poc`, `--vp-va`; defined in `index.css` for light/dark.
- **Resize:** primitive auto-redraws on `requestUpdate`; recompute only when `chartWidth` changes by >10%.
- **Zoom/pan sync (Visible Range only):** subscribe to visible range, recompute in worker, repaint.
- **Touch:** primitive is non-interactive; selection handles for Fixed Range live in a sibling absolutely-positioned React layer above the canvas (handles only, not the histogram).

## 6. UI / UX

### 6.1 Toolbar placement
Bottom floating toolbar order (mobile, left-to-right):
```
[Drawings] [Indicators] [SMC] [AVWAP] [Volume Profile] [Templates] [⋯]
```
VP sits to the right of AVWAP — both are price-level analytical overlays, grouped visually.

### 6.2 Bottom sheet
Tapping the VP button opens a sheet with three sections:

```
┌─ Volume Profile ───────────────── × ─┐
│ ⓘ Approximated from candle data      │
│                                       │
│ Type:  [Visible] [Session] [Fixed*]  │
│        [Auto-Anchored*]   * = Pro     │
│                                       │
│ Active profiles (2/3)                 │
│  • Session — Today        [edit] [×]  │
│  • Visible Range          [edit] [×]  │
│                                       │
│ ── Settings (applies to selected) ──  │
│ Sensitivity: ◯ Fine ● Normal ◯ Coarse│
│ Bins (derived):       84              │
│ Value Area %:    [——●———] 70          │
│ Show POC:        [✓]                  │
│ Show VAH/VAL:    [✓]                  │
│ Show HVN/LVN:    [ ] (Pro)            │
│ Side:    [Right] [Left] [Symmetric]   │
│ Width:   [——●———] 28%                 │
└───────────────────────────────────────┘
```

### 6.3 Context menu (long-press a profile)
Edit range · Duplicate · Convert to Fixed · Copy POC price · Set price alert at POC · Remove.

## 7. Mobile Experience

- **Range selection (Fixed):** two 44px handles, top of chart, snap to candle boundaries; haptic tick on snap (`Haptics.impact('Light')`).
- **Edit mode:** tap an existing profile → handles re-appear with ✓ / ✕ floating buttons above the bottom toolbar.
- **Gesture isolation:** when a handle is being dragged, set `chartInteractionFlag` so pan/zoom is suppressed (reuse `useChartInteractionFlag`).
- **Small screens (<360):** force `Side=Right`, hide HVN/LVN markers, sensitivity defaults to Coarse.
- **Landscape:** profile width scales to 18% of width.

## 8. Performance

### 8.1 Complexity
- Distribution: O(N · B_per_candle) where B_per_candle = average bins a candle's range overlaps (~3–8). For N=5000, B=5 → 25k ops — trivial.
- Aggregation: O(N · B).
- POC/VA: O(numBins) ≤ 240.

### 8.2 Reconciling 5k-candle / 60fps target vs existing 1k-ceiling
- **Move binning to a Web Worker:** new `src/workers/volumeProfile.worker.ts`. Main thread posts `{candles_subset, config}`, worker returns `VolumeProfileResult`. Reuses `backtestWorkerClient.ts` pattern.
- **Memoize by hash:** key = `sha1(symbol|timeframe|firstTime|lastTime|candleCount|configHash)`. LRU(8).
- **Incremental update:** on new last candle, subtract old last-candle's contribution and add new — bin set unchanged.
- **Visible Range debounce:** 120ms; cancel in-flight worker job on superseded range.
- **Render:** only visible bins drawn (cull bins outside `priceToCoordinate` viewport).

### 8.3 Caching
- In-memory LRU per chart instance.
- No localStorage caching of computed bins — recompute is cheap and avoids stale data.
- Profile *definitions* (anchors, settings) persist to localStorage keyed by symbol, mirroring `loadAvwapAnchors`.

## 9. Premium Positioning

**Separate "Volume Analysis" module.** Not an indicator (it's range-based, not series-based) and not SMC (different conceptual domain). Toolbar button is sibling to SMC/AVWAP buttons. Settings sheet is its own component, no shared shell with AVWAP/SMC sheets (different content density), but reuses the same `AppBottomSheet` primitive for visual consistency.

Credit gating: Fixed/Auto-Anchored = 1 credit per *new* profile (not per recompute); Visible/Session free.

## 10. Future Roadmap

- **Phase 1 (now):** OHLCV + triangular distribution. Visible/Session/Fixed/Auto-Anchored. POC/VAH/VAL/HVN/LVN.
- **Phase 2:** higher-TF candle storage in Supabase → Developing POC/VA over the session, profile comparison across N prior sessions, composite multi-day profiles.
- **Phase 3:** tick-data vendor (e.g. Polygon/Databento) → **true** TPO time-based profile, tick-accurate POC, delta (buy vs sell) profile. Disclaimer flips from "approximated" to "tick-accurate".
- **Phase 4:** market profile letters, IB (initial balance), single prints, naked POCs, value area migration analytics, alerts on POC touch/break.

## 11. Data Models

```ts
// src/lib/volumeProfile.ts
export type VolumeProfileType = 'visible' | 'session' | 'fixed' | 'auto_anchored';
export type Sensitivity = 'fine' | 'normal' | 'coarse';

export interface VolumeProfileConfig {
  id: string;
  type: VolumeProfileType;
  startTime?: number;        // fixed/auto_anchored
  endTime?: number;
  sessionRef?: 'today' | 'yesterday' | { offset: number };
  anchorRef?: { kind: 'swing_high' | 'swing_low' | 'trend_change' };
  sensitivity: Sensitivity;
  valueAreaPct: number;      // default 70
  showPoc: boolean;
  showVa: boolean;
  showHvnLvn: boolean;
  side: 'right' | 'left' | 'symmetric';
  widthPct: number;          // 8..50
  color?: string;
}

export interface VpBin {
  priceLow: number;
  priceHigh: number;
  priceMid: number;
  volume: number;
  inValueArea: boolean;
  isHvn: boolean;
  isLvn: boolean;
}

export interface VolumeProfileResult {
  bins: VpBin[];
  poc: number;
  vah: number;
  val: number;
  totalVolume: number;
  binWidth: number;
  numBins: number;
  rangeStart: number;
  rangeEnd: number;
  computedAt: number;
  approxNote: 'triangular_close_weighted_ohlcv';
}

export function calculateVolumeProfile(
  candles: OHLCV[],
  config: VolumeProfileConfig
): VolumeProfileResult;
```

## 12. React Component Structure

```
src/
├── lib/
│   ├── volumeProfile.ts                         # pure compute
│   └── chartPrimitives/
│       └── volumeProfilePrimitive.ts            # canvas renderer
├── hooks/
│   └── useVolumeProfile.ts                      # state, persistence, worker bridge
├── workers/
│   └── volumeProfile.worker.ts
└── components/
    ├── chart/
    │   ├── VolumeProfileToolbarButton.tsx
    │   ├── VolumeProfileSheet.tsx               # settings bottom sheet
    │   ├── VolumeProfileRangeHandles.tsx        # Fixed/Auto edit handles
    │   └── VolumeProfileActiveList.tsx
    └── chart/integration:
        └── TradingChart.tsx                     # mount primitive, wire hook
```

## 13. Lovable Implementation Plan (PR-sized chunks)

1. **PR-1 Compute core** — `src/lib/volumeProfile.ts` + unit tests (`src/test/volumeProfile.test.ts`) covering triangular distribution, doji, zero-volume, POC/VAH/VAL on synthetic data with a known POC.
2. **PR-2 Primitive** — `volumeProfilePrimitive.ts` (mirror `rectanglePrimitive.ts`), static demo with hardcoded bins on `TradingChart`.
3. **PR-3 Hook + persistence** — `useVolumeProfile.ts`, localStorage shape, integrate into `TradingChart` for the Visible Range type only, no worker yet.
4. **PR-4 Toolbar + sheet** — button placement after AVWAP, settings sheet UI, wire sensitivity/VA%/visibility toggles.
5. **PR-5 Session type** — reuse `todayMarketSessionUtcSec`, Today/Yesterday selector.
6. **PR-6 Web Worker** — move binning to `volumeProfile.worker.ts`, add LRU memo, debounced visible-range recompute.
7. **PR-7 Fixed Range** — drag handles component, edit mode, credit gating via `useCredits`.
8. **PR-8 Auto-Anchored** — reuse `findLastSwingIndex`, anchor picker.
9. **PR-9 HVN/LVN** — detection + markers, Pro gating.
10. **PR-10 Polish** — haptics, theme tokens in `index.css`, landscape rules, gamification XP hook (`USE_VOLUME_PROFILE`), disclaimer copy.

## 14. ASCII — rendered chart with VP

```
Price │
 110 ─┤                              ╱╲              ▓
 108 ─┤                       ╱╲   ╱   ╲           ▓▓▓ ← VAH
 106 ─┤                ╱╲   ╱   ╲ ╱     ╲        ▓▓▓▓▓
 104 ─┤         ╱╲   ╱   ╲╱            ╲      ▓▓▓▓▓▓▓ ◀ POC (dashed)
 102 ─┤   ╱╲  ╱   ╲╱                     ╲   ▓▓▓▓▓▓
 100 ─┤  ╱   ╲                              ▓▓▓▓     ← VAL
  98 ─┤                                       ▓▓
      └──────────────────────────────────────────────►
                                              [profile, right-aligned]
```

## 15. Open Questions (none blocking — sensible defaults shipped)

- Should Auto-Anchored "trend change" use Supertrend or HMA slope? → Default to last opposite-kind strict swing (already in `detectStrictSwings`), revisit after user feedback.
- Show split buy/sell volume? → **No, ever, on OHLCV.** Inferring it is misleading; ship only when Phase-3 tick data arrives.

---

Approve to begin with PR-1 (compute core + tests).

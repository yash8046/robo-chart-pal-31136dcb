# Anchored VWAP — Implementation Spec v2 (Pro Edition)

Status: build spec. Supersedes v1. Lives inside Charts page alongside SMC, Liquidity Sweep, Indicators.
Audience: Lovable agent (build directly after this plan), quant/product reviewers.
Compliance: Non-advisory. All insights labelled **AI Insight** and worded observationally — never "buy/sell/target/stop". Use **BULLISH / BEARISH / NEUTRAL bias** only.

---

## 0. What changes vs v1

v1 shipped: line-only AVWAP, 4 quick anchors, custom picker, 3 cap, 3 colors, 5 learn cards.
v2 adds: **VWAP bands (σ)**, **5 anchors**, **SMC-driven anchors (BOS/CHoCH/Sweep/OB)**, **Smart Anchor (one-tap)**, **source selector (HLC3/OHLC4/Close)**, **30+ insight templates**, **SMC confluence scoring**, **alerts**, **debug/validation panel**, **presets (Beginner/Balanced/Advanced)**, **richer anchor markers**.

---

## 1. Feature Overview

**Name:** Anchored VWAP (AVWAP)
**Subtitle:** "Average price traders have paid since a key moment — and the volatility envelope around it."
**Entry:** Bottom Tool Dock → **AVWAP** (Anchor icon), between SMC and Indicators (unchanged from v1).
**Wired into:** `TradingChart.tsx` (stocks) and `CryptoChart.tsx` (crypto). Same hook & renderer power both.

**Out of scope (v1.x deferred → §15):** chart-tap-to-anchor gesture, earnings/dividend/gap auto-anchors (no event feed), per-anchor band overrides, cross-symbol AVWAP comparison.

---

## 2. Calculation Validation (Math Layer)

### 2.1 Core formula

```
AVWAP_t = Σ(src_i · v_i) / Σ(v_i),   i ∈ [anchorIndex, t]
```

- `src_i` = price source (see 2.2).
- `v_i` = candle volume; if **entire window** has zero volume → fall back to `v_i = 1` (equal weight). Already in v1.
- Output is monotonically extended on each new candle: never recomputed from scratch except on anchor/source/timeframe change (perf).

### 2.2 Price source (`AvwapSource`)

| Key | Formula | Default | Notes |
|---|---|---|---|
| `hlc3` | (H + L + C) / 3 | ✅ | Matches TradingView "Typical Price". |
| `ohlc4` | (O + H + L + C) / 4 | | Smoother. |
| `close` | C | | Closest to chart price. |
| `hl2` | (H + L) / 2 | | "Median Price". |

Global setting in `AnchoredVwapSettings.source`. Applied to **all** anchors (no per-anchor override v1.x).

### 2.3 Bands (Standard Deviation)

For each candle `i` after the anchor:

```
dev_i        = src_i − AVWAP_i
weightedVar  = Σ(v_i · dev_i²) / Σ(v_i)         // volume-weighted variance from anchor
σ_i          = sqrt(weightedVar)
Upper_k(i)   = AVWAP_i + k · σ_i
Lower_k(i)   = AVWAP_i − k · σ_i
```

Supported `k` values: **1, 2, 3** (TradingView parity). Settings expose `bandCount: 0|1|2|3` and `bandMultiplierStep` (default 1.0; user-tunable 0.5–3.0 with 0.25 step for power users).

Equal-weight fallback (no volume) → variance is unweighted.

### 2.4 Validation (Debug Mode)

Toggle **Debug** in settings → shows a floating card on the chart (top-right under PriceAlertPanel):

```
ANCHOR     Swing Low — 18 Jun 10:30 IST    @ ₹2,541.20
SOURCE     HLC3        BANDS: ±1σ, ±2σ
SAMPLES    342 candles since anchor
ΣV         12,438,221   (or "vol fallback" badge)
AVWAP now  ₹2,612.84
±1σ now    ₹2,587.10 / ₹2,638.58
TV diff    — (manual cross-check)
```

User can long-press the row to **Copy CSV** of all (`time, src, vol, cumPV, cumV, avwap, sigma`) for spreadsheet cross-check against TradingView. Re-uses `csvExport.ts`.

---

## 3. Anchor System

### 3.1 Anchor types (`AnchorType`)

| Type | Source | Detection | Short | Color hint |
|---|---|---|---|---|
| `session_open` | clock | `findSessionOpenIndex` (existing) | **TO** | hsl(38 92% 58%) amber |
| `prev_session_open` | clock | `findPrevSessionOpenIndex` | **YO** | hsl(38 60% 50%) bronze |
| `swing_high` | structure | `detectStrictSwings(candles,3)` last `kind:'high'` | **SH** | hsl(0 80% 60%) red |
| `swing_low` | structure | same, `kind:'low'` | **SL** | hsl(142 70% 45%) green |
| `bos` | SMC | latest `SmcResult.bos[]` (last confirmed BOS event); anchor index = BOS break candle | **BOS** | hsl(190 85% 55%) cyan |
| `choch` | SMC | latest `SmcResult.choch[]` (most recent CHoCH event) | **CH** | hsl(270 80% 65%) violet |
| `sweep` | SMC | latest `SweepEvent` with `tier ∈ {A,B}` only; anchor = sweep candle | **LS** | hsl(48 95% 55%) gold |
| `order_block` | SMC | nearest **active** OB to current price (bull OB if price above, bear OB if below); anchor = OB origin candle | **OB** | hsl(280 60% 55%) purple |
| `custom` | user | user picks from list of last 200 candles | **C** | next free color |
| `earnings` | future | — | **EA** | (disabled with "Coming Soon" tag) |
| `gap` | future | — | **GAP** | (disabled) |

**SMC-driven anchors need SMC result.** Pipeline:
- `useAnchoredVwap` accepts optional `smcResult?: SmcResult` arg.
- When user taps `bos/choch/sweep/order_block` and SMC isn't running, show toast: *"Enable Smart Money detection to use this anchor. [Open SMC]"* — button opens `SmcBottomSheet`.

### 3.2 Smart Anchor (one-tap)

Top primary CTA in the sheet. Algorithm (first match wins):

1. **Latest CHoCH** within last 80 candles → use `choch` anchor (highest structural significance).
2. Else **latest BOS** within last 60 candles → `bos`.
3. Else **latest tier-A/B sweep** within 40 candles → `sweep`.
4. Else **most recent swing low** if current trend up, **swing high** if trend down. Trend = sign of (close − SMA(20)).
5. Else `session_open`.

Show a one-line **reason chip** under the button:
*"Anchored to latest CHoCH — 18 Jun 14:45 IST."*

If picked twice consecutively without other state change, it just replaces (no duplicate).

### 3.3 Multiple anchors

- **Max 5** simultaneous (was 3). UI guard + toast if exceeded.
- Same-type toggle (existing v1 behavior for session/swing types) extended to BOS/CHoCH/Sweep/OB so a second tap removes.
- Custom anchors stack freely up to cap.
- Color assignment: deterministic palette of 8 (no overlap with EMA/SMA defaults):
  ```
  amber, violet, cyan, green, red, gold, purple, bronze
  ```
  `nextAvwapColor` skips colors already in use.

### 3.4 Anchor persistence

- LocalStorage key (existing): `algo.avwap.anchors.v1.{symbol}`.
- On symbol change: load only that symbol's anchors. Auto-pruned if anchor timestamp falls outside loaded candle window (toast: *"Anchor outside loaded range — removed."*).
- On timeframe change: re-resolve `anchorIndex` from `anchorTime` (existing). If still outside range, prune.
- "Auto-remove session anchors on new session" (existing) honored.

---

## 4. VWAP Bands — UX

### 4.1 Toggle ladder

Settings → **Bands** segmented control: `Off | 1σ | 2σ | 3σ`. Default per preset (§13).

### 4.2 Rendering

- Each band uses two `LineSeries` (upper & lower) per anchor with `color = inst.color`, `lineStyle: dotted` (style id `1`), `lineWidth: 1`, `lastValueVisible: false`, `priceLineVisible: false`.
- Optional fill: when `bandCount ≥ 1` **AND** only **one** anchor active, render a faint area fill between ±1σ using a `BaselineSeries`-like approach (or two filled regions via `lineType: 0` with `topColor`/`bottomColor` ≈ `inst.color` at α 0.06). When ≥2 anchors active, fills are auto-disabled to prevent visual mud — bands stay as dotted lines.
- Mid line: existing AVWAP line (solid/dashed per setting), `lineWidth: 2`.

### 4.3 Beginner explanations (in Learn tab)

> **±1σ ≈ 68% of moves stay inside.** Touching the upper band = price is statistically stretched up. Touching the lower band = stretched down.
> **±2σ ≈ 95%.** Reaches here are uncommon — often mean-reversion zones.

---

## 5. Visual Design

### 5.1 Mid line

- `lineWidth: 2`, solid (default) or dashed (setting).
- `title: "AVWAP · {SHORT}"` (e.g. `AVWAP · CH`), shown on right price scale via `lastValueVisible`.
- Glow: not used (perf). Color comes from anchor palette.

### 5.2 Anchor marker (improved)

Replaces v1 circle with a richer pictogram via `createSeriesMarkers`:

| Anchor | Shape | Position | Text |
|---|---|---|---|
| TO / YO | `arrowUp` | `belowBar` | `⚓ TO` / `⚓ YO` |
| SH | `arrowDown` | `aboveBar` | `⚓ SH` |
| SL | `arrowUp` | `belowBar` | `⚓ SL` |
| BOS | `square` | `inBar` | `⚓ BOS` |
| CH | `square` | `inBar` | `⚓ CH` |
| LS (sweep) | `circle` | `inBar` | `⚓ LS` |
| OB | `square` | `inBar` | `⚓ OB` |
| Custom | `circle` | `inBar` | `⚓ C` |

Markers are merged with existing SMC marker stream (SMC owns its `createSeriesMarkers`; AVWAP owns its own — already the case). No conflict.

### 5.3 Active anchors strip (on-chart chip row)

When ≥1 anchor active, render a horizontal chip row pinned **top-left of chart** (z-20, behind PriceAlertPanel which is top-right). Each chip:

```
[●colored dot] CH  ₹2,541  ✕
```

Tap dot/label → re-centers chart on anchor candle (`chart.timeScale().scrollToPosition(anchorIndex - lastIndex, true)`).
Tap ✕ → removes anchor (same as in sheet).
Long-press → opens settings for that anchor (color / dashed / bands override — v2 keeps these global; future).

### 5.4 Empty state

When no anchors: dock icon shows `avwapActive=false`, no chart overlays.

---

## 6. Smart Insights

### 6.1 Engine

`src/lib/anchoredVwapInsights.ts` (new):

```
buildInsights(candles, smcResult, anchors[], settings): InsightCard[]
```

Each `InsightCard`:
```
{
  id: string,
  anchorId: string | null,        // null = multi-anchor confluence
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL',
  strength: 1|2|3,                 // tier
  title: string,                   // ≤ 50 chars
  body: string,                    // ≤ 140 chars, observational
  evidence: string[],              // bullet evidence
}
```

Recomputes on candle close or anchor/setting change. Capped at 6 cards shown (sorted by strength desc, then recency).

### 6.2 Templates (≥30)

Each line below is a template. Tokens: `{ANCHOR}` (e.g. "Swing Low — 18 Jun"), `{PRICE}`, `{AVWAP}`, `{σ}`, `{DIST_PCT}`.

**Position relative to mid (8)**
1. **Above {ANCHOR} AVWAP** — "Price ({PRICE}) is {DIST_PCT}% above {AVWAP}. Buyers since anchor are in profit. BULLISH bias."
2. **Below {ANCHOR} AVWAP** — mirror; BEARISH bias.
3. **At {ANCHOR} AVWAP (±0.2%)** — NEUTRAL; "Decision zone — watch reaction."
4. **Stretched above +1σ** — BULLISH/NEUTRAL; "Statistically extended; mean-reversion risk."
5. **Stretched below −1σ** — mirror.
6. **Beyond +2σ** — NEUTRAL; "Rare upside extension — reversion or breakout regime."
7. **Beyond −2σ** — mirror.
8. **Inside ±1σ value zone** — NEUTRAL; "Trading inside the value area."

**Interactions (8)**
9. **Reclaimed AVWAP** — last 3 bars crossed from below to above and held. BULLISH.
10. **Lost AVWAP** — mirror. BEARISH.
11. **Tested AVWAP as support** — wick down to AVWAP, close above, last 2 bars. BULLISH.
12. **Tested AVWAP as resistance** — mirror. BEARISH.
13. **Rejection at +1σ** — wick above +1σ, close back inside. BEARISH bias.
14. **Rejection at −1σ** — mirror. BULLISH bias.
15. **Squeeze (σ contracting)** — σ at 20-bar low. NEUTRAL; "Volatility compression — expansion likely."
16. **Expansion (σ at 20-bar high)** — NEUTRAL; "Volatility expansion in progress."

**Confluence — multi-anchor (4)**
17. **Two AVWAPs converging (<0.3% apart)** — BULLISH or BEARISH per slope alignment.
18. **Stacked support** — price above ≥2 AVWAPs simultaneously. BULLISH.
19. **Stacked resistance** — mirror.
20. **Cross-anchor squeeze** — price pinned between two AVWAPs <0.5% apart for 5+ bars. NEUTRAL.

**SMC confluence (10) — only when SMC result available**
21. **Bullish CHoCH + price above CHoCH-AVWAP** → BULLISH strength **+1**.
22. **Bearish CHoCH + price below CHoCH-AVWAP** → BEARISH strength **+1**.
23. **Bullish BOS + AVWAP held as support** → BULLISH strength **+1**.
24. **Bearish BOS + AVWAP lost** → BEARISH strength **+1**.
25. **Bullish OB tag at AVWAP** (active bull OB overlaps AVWAP ±0.3%) → BULLISH strength **+2**.
26. **Bearish OB tag at AVWAP** → BEARISH strength **+2**.
27. **Liquidity sweep low + AVWAP reclaim** → BULLISH strength **+2** ("Sweep + reclaim — classic stop-run reversal pattern.").
28. **Liquidity sweep high + AVWAP loss** → BEARISH strength **+2**.
29. **FVG fill at AVWAP** (active FVG overlaps AVWAP) → bias of FVG; strength **+1**.
30. **Equal highs/lows at AVWAP ±1σ** → NEUTRAL; "Liquidity pool aligned with AVWAP band."

All copy ends with observational phrasing. **Never** prescribe action.

### 6.3 Scoring rules (confidence delta)

When `useAIAnalysis` / `useTechnicalSummary` consume AVWAP insights:

| Condition | Δ confidence | Direction |
|---|---|---|
| Single AVWAP alignment with trend | +3 | matching |
| Multi-anchor stacked support/resistance | +5 | matching |
| SMC + AVWAP confluence (templates 21–30) | +8 | per bias |
| Price beyond ±2σ against bias | −4 | opposing |

Caps at ±15 total AVWAP contribution per analysis. Exposed via `getAvwapConfidenceContribution(insights, baseBias)` for `confidenceEngine.ts` to consume.

---

## 7. SMC Integration (Critical)

### 7.1 Data flow

```
useSmcAnalysis (existing) ──▶ SmcResult
                                  │
                                  ▼
               useAnchoredVwap({ ..., smcResult })
                                  │
        ┌─── auto-anchor detection (BOS/CHoCH/Sweep/OB)
        ├─── Smart Anchor algorithm (§3.2)
        └─── insight engine (§6.2 templates 21–30)
```

`useAnchoredVwap` becomes SMC-aware but **not SMC-dependent**: missing `smcResult` simply disables SMC anchors & insights; everything else works.

### 7.2 OB-AVWAP overlap detection

```
overlap(ob, avwapNow, tolPct = 0.3) =
   |avwapNow − ob.midPrice| / avwapNow ≤ tolPct/100
```

Active OB list comes from `SmcResult.orderBlocks` filtered by `mitigated === false`.

### 7.3 Sweep-reclaim window

A "sweep + AVWAP reclaim" event needs:
- Sweep within last `8` candles, AND
- AVWAP cross in same direction as sweep within next `5` candles, AND
- Close holds above/below AVWAP for ≥2 bars.

These thresholds live in `ANCHORED_VWAP_TUNING` (single export, easy to A/B).

---

## 8. Auto-Anchor Engine

Public surface:

```
detectSmartAnchor(candles, smcResult?): { type, anchorIndex, reason }
```

Drives the **Smart Anchor** CTA (§3.2). Also called by the **Beginner preset** (§13) on first open of the sheet for a new symbol so the user never sees an empty chart.

If detection fails entirely → returns `{ type: 'session_open', ..., reason: "Defaulted to today's open." }`.

---

## 9. Settings Architecture

`AnchoredVwapSettings` (extended):

```
{
  // Existing
  maxAnchors: 5,                       // was 3
  lineStyle: 'solid' | 'dashed',
  showAnchorLabels: boolean,
  autoRemoveSessionOnNewSession: boolean,

  // New (v2)
  source: 'hlc3' | 'ohlc4' | 'close' | 'hl2',
  bandCount: 0 | 1 | 2 | 3,
  bandMultiplier: number,              // default 1.0
  bandFillWhenSingle: boolean,         // default true
  showInsights: boolean,               // default true (beginner) / true (balanced) / true (advanced)
  showActiveStrip: boolean,            // chip row on chart — default true
  showAnchorMarker: boolean,
  showTooltips: boolean,
  debugMode: boolean,                  // dev validation panel
  preset: 'beginner' | 'balanced' | 'advanced' | 'custom',
  alerts: {
    onCross: boolean,
    onTouch: boolean,
    onReclaim: boolean,
    onReject: boolean,
    onBandHit: boolean,
    onConfluence: boolean,
  }
}
```

Migration: old keys `{maxAnchors, lineStyle, showAnchorLabels, autoRemoveSessionOnNewSession}` merged with new defaults on first v2 load (existing `loadAvwapSettings` already spreads defaults).

---

## 10. Alerts

Re-use existing `usePriceAlerts` LocalStorage scheme; new alert kind `'avwap'` with payload:

```
{
  kind: 'avwap',
  symbol,
  anchorId,
  trigger: 'cross_up' | 'cross_down' | 'touch' | 'reclaim' | 'reject' | 'band_hit' | 'confluence',
  bandK?: 1|2|3,             // for band_hit
  createdAt,
}
```

Evaluation loop runs on each new candle close:

- `cross_up/down`: previous bar on one side, current bar closed on the other.
- `touch`: low ≤ AVWAP ≤ high in current bar (no close requirement).
- `reclaim`: cross + 2-bar hold (matches insight template 9/10).
- `reject`: wick beyond, close back inside (template 11–14).
- `band_hit`: high ≥ +kσ or low ≤ −kσ for selected `k`.
- `confluence`: any §6.2 template 17–30 fires.

Notification: existing `useNotifications` → toast + (native) push. Throttle: max 1 alert per anchor per `trigger` per 5 minutes.

UI: in Settings tab → **Alerts** section with per-trigger switches. Per-anchor enable toggles in v2.1 (global only for v2).

---

## 11. Performance Optimization

- **Incremental compute:** persist `{cumPV, cumV, cumV·dev²}` per anchor in a ref; on new candle, append O(1). Full recompute only on anchor change, source change, timeframe change, or symbol switch.
- **Debounce render:** `syncAnchoredVwap` runs inside `requestAnimationFrame` (already gated by parent effect deps). Skip when chart in interaction (use `useChartInteractionFlag`).
- **Series cap:** with 5 anchors + 3 band-pairs each → up to 5 + 5·2·3 = 35 line series. Acceptable on lightweight-charts; gate at runtime: if device is low-end (`navigator.deviceMemory < 4`) auto-cap `bandCount ≤ 1`.
- **Insight engine:** runs at most once per second; memoized on `(lastCandleTime, anchorsHash, settingsHash, smcResultHash)`.
- **Storage:** anchors per symbol ≤ 5; settings global. All under `algo.avwap.*` keys.

---

## 12. Mobile UX (Bottom Sheet redesign)

**Sheet structure** (replaces v1 3-tab):

```
┌─────────────────────────────────────────────┐
│  Anchored VWAP                          ✕   │
│  ┌──────────────────────────────────────┐  │
│  │  ⚓  Smart Anchor   ↺                 │  │  ← primary CTA
│  │  Anchored to latest CHoCH — 18 Jun   │  │
│  └──────────────────────────────────────┘  │
│                                             │
│  [ Presets ] [ Custom ] [ Active 2/5 ]      │  ← sticky tabs
│  [ Learn   ] [ Settings ] [ Debug ]         │
│                                             │
│  …tab content scroll…                       │
└─────────────────────────────────────────────┘
heightPct: 78 (was 70)
```

### Tabs

- **Presets** — Beginner / Balanced / Advanced cards (§13). Selecting one applies settings + (optionally) adds anchors.
- **Custom** — Quick anchors (4 from v1 + BOS/CHoCH/Sweep/OB grid below, greyed if SMC off) + scrollable last-200 picker.
- **Active** — list of current anchors with color dot, label, anchor price, distance from current price, ✕ button, "Re-center" tap.
- **Learn** — see §14.
- **Settings** — full controls per §9, grouped: *Calculation, Bands, Display, Alerts, Advanced.*
- **Debug** — only visible when `debugMode=true` (§2.4).

Touch targets ≥44px. Sticky tab bar. Bottom safe-area padding via existing `ToolBottomSheet`.

---

## 13. Default Presets

Selecting a preset writes settings + (if "Apply anchors" on) seeds anchors.

| Preset | Source | Bands | Insights | Anchors seeded |
|---|---|---|---|---|
| **Beginner** | hlc3 | 0 | on, simple | Smart Anchor only |
| **Balanced** ⭐ | hlc3 | 1σ (filled) | on | Smart Anchor + Today's Open |
| **Advanced** | hlc3 | 2σ | on | Latest CHoCH + Latest Swing Low + Today's Open |

Apply button = idempotent: clears existing anchors first if "Replace anchors" is checked (default true on first apply).

---

## 14. Learn Tab (≥10 cards)

1. What is VWAP? (≤80 words)
2. What is Anchored VWAP — and why it beats regular VWAP.
3. Why traders use AVWAP (institutional benchmark, fair value).
4. AVWAP as support & resistance — the basic mental model.
5. Reading the bands — ±1σ and ±2σ in plain English.
6. Trend confirmation with AVWAP slope.
7. Multi-anchor confluence — stacked support/resistance.
8. SMC + AVWAP: anchoring to BOS, CHoCH, sweeps, OBs.
9. Common mistakes (anchoring random candles, too many lines, ignoring volume gaps).
10. Pro tips (combine session + swing, watch ±1σ rejections, use Smart Anchor when unsure).

Each card: title, 2–4 sentence body, optional inline mini-diagram (CSS only).

---

## 15. Future Enhancements (deferred)

- **Tap-to-place anchor** on the chart (long-press on candle).
- **Earnings / dividend / split anchors** (requires events feed).
- **Gap anchors** (auto-detect % gap > threshold at session open).
- **Per-anchor band/color overrides.**
- **Cross-symbol AVWAP** (compare NIFTY-anchored line on a stock).
- **AVWAP backtest module** in `StrategyBuilder` (reclaim/reject rules).
- **Server-side anchor sync** across devices via Supabase.
- **Voice insight** ("Read the AVWAP picture") through AI Bot.

---

## 16. Analytics Events

Fire via `productAnalytics.track(name, payload)`:

```
avwap_open_sheet                  { symbol, region }
avwap_smart_anchor_used           { resolvedType, reason }
avwap_anchor_added                { type, total, hasBands, source }
avwap_anchor_removed              { type, total }
avwap_preset_applied              { preset }
avwap_source_changed              { from, to }
avwap_bands_changed               { bandCount, multiplier }
avwap_alert_created               { trigger }
avwap_alert_fired                 { trigger, anchorType }
avwap_insight_shown               { templateId, bias, strength }
avwap_debug_opened                { symbol }
avwap_anchor_outside_range_pruned { type }
```

Sampling: 1.0 for setup events, 0.25 for `insight_shown` to keep volume sane.

---

## 17. Success Criteria

1. **Math parity** with TradingView Anchored VWAP for HLC3 source on 5 spot-check symbols (NIFTY, RELIANCE, AAPL, TSLA, BTCUSDT) on 5m/15m/1H/1D — max diff ≤ 0.05% at last bar.
2. **Bands parity** — ±1σ/±2σ within ≤0.10% of TV at last bar.
3. **5 anchors + 2σ bands** renders <16ms frame on mid-tier Android (Pixel 6a class).
4. **Smart Anchor** picks a meaningful structural anchor ≥80% of the time across 50 stress charts (manual review).
5. **Zero recommendation language** (regex scan in tests: `\b(buy|sell|long|short|enter|exit|target|stop[\s-]?loss)\b` against insight templates returns empty).
6. **All anchor types** survive a timeframe switch round-trip without ghosting/duplication.
7. **Debug CSV** matches in-app values exactly (no rounding drift).

---

## 18. Implementation Order (for build phase)

1. Math layer: extend `anchoredVwap.ts` with `source`, σ-bands, `ANCHORED_VWAP_TUNING`.
2. Settings & migration in `useAnchoredVwap.ts` (5 cap, new keys).
3. SMC-aware finders: `findBosAnchorIndex / findChochAnchorIndex / findSweepAnchorIndex / findOrderBlockAnchorIndex`. Accept `SmcResult` from hook.
4. `detectSmartAnchor` engine.
5. Renderer: bands (`syncAnchoredVwap` extended), improved markers, optional area fill.
6. Insight engine: `anchoredVwapInsights.ts` + 30+ templates + scoring API.
7. Alerts: new `'avwap'` kind in `usePriceAlerts` + evaluation loop.
8. Sheet redesign: tabs (Presets/Custom/Active/Learn/Settings/Debug), Smart Anchor CTA, SMC-anchor grid, alerts UI.
9. On-chart active strip + re-center action.
10. Debug panel + CSV export.
11. Analytics wiring.
12. Vitest unit tests: math, σ-bands, smart anchor, insight bias, recommendation-language regex.
13. Update `mem://features/...` with a new `anchored-vwap` memory entry.

End of spec.

# Candlestick Pattern Engine — Production Redesign Specification

**Status:** Design only. No code. Awaiting "build it" approval.

**Goal:** Replace the current over-triggering pattern engine with a production-grade, hierarchy-aware, trend-validated, ATR-normalized detector that produces clean, professional, TradingView-quality output. Quality over quantity.

---

## 1. ARCHITECTURE OVERVIEW

```
candles[]
   │
   ▼
[1] Context Pre-Compute  ── ATR(14), EMA(20/50), trend regime, volatility regime, swing pivots, volume MA(20)
   │
   ▼
[2] Raw Pattern Scan     ── all single/2/3-candle detectors run in parallel, anchored at bar N
   │
   ▼
[3] Trend/Volatility Validation  ── reject patterns whose required context is absent
   │
   ▼
[4] Confidence Scoring (0–100)   ── 7-factor weighted model
   │
   ▼
[5] Hierarchy Suppression        ── larger pattern hides smaller children sharing bars
   │
   ▼
[6] Conflict Resolution          ── per-bar winner-take-all by priority × confidence
   │
   ▼
[7] False-Positive Filters       ── min size, min ATR, min confidence, min trend strength
   │
   ▼
[8] Preset Filter + Cap          ── Balanced / Advanced / Expert; max-N visible
   │
   ▼
[9] Adaptive Renderer            ── zoom-aware labels, anti-overlap
```

Pipeline is pure and memoized per `(symbol, timeframe, lastBarTime)`. Recompute target <15ms on 1k bars.

---

## 2. CONTEXT PRE-COMPUTE (per bar)

For each bar `i` compute and cache:

| Field | Definition |
|---|---|
| `atr14` | Wilder ATR over 14 bars |
| `body` | `abs(close − open)` |
| `range` | `high − low` |
| `upperWick` | `high − max(open,close)` |
| `lowerWick` | `min(open,close) − low` |
| `bodyPct` | `body / range` |
| `bodyAtr` | `body / atr14` |
| `rangeAtr` | `range / atr14` |
| `ema20`, `ema50` | standard EMA |
| `trend` | see §3 |
| `vol` | `low` / `normal` / `high` based on `atr14 / SMA(atr14,50)` |
| `volRatio` | `volume / SMA(volume,20)` |
| `swingHigh`, `swingLow` | fractal pivot (2-2) flag |

**Normalization rule:** all "small/medium/large" body checks use `bodyAtr`, never absolute price or arbitrary % of range alone.

- Tiny body: `bodyAtr < 0.15`
- Small body: `bodyAtr < 0.35`
- Medium body: `0.35 ≤ bodyAtr < 0.8`
- Large body: `bodyAtr ≥ 0.8`
- Marubozu-like: `bodyPct ≥ 0.85` AND `bodyAtr ≥ 0.7`

---

## 3. TREND VALIDATION ENGINE

Trend regime at bar `i` is the **majority vote** of three signals, evaluated over the **last 10 bars ending at i−1** (we exclude the pattern's own bars):

1. **Slope:** linear regression slope of close over 10 bars, normalized by ATR. `> +0.10 atr/bar` = up, `< −0.10` = down.
2. **EMA stack:** `close > ema20 > ema50` = up; inverse = down.
3. **Swing structure:** higher-highs+higher-lows (last 2 pivots) = up; lower-lows+lower-highs = down.

Output: `uptrend | downtrend | range` plus `trendStrength ∈ [0,1]` = fraction of signals agreeing × normalized slope magnitude (cap 1).

### Required context per pattern

| Pattern | Required prior trend | Min `trendStrength` |
|---|---|---|
| Hammer, Morning Star, Bullish Engulfing, Piercing, 3 Inside Up, 3 Outside Up, Bullish Kicker, Tweezer Bottom, Bullish Abandoned Baby, Three White Soldiers | downtrend (or pullback inside uptrend ≥ 5 bars red) | 0.35 |
| Shooting Star, Hanging Man, Evening Star, Bearish Engulfing, Dark Cloud, 3 Inside Down, 3 Outside Down, Bearish Kicker, Tweezer Top, Bearish Abandoned Baby, Three Black Crows | uptrend (or rally inside downtrend ≥ 5 bars green) | 0.35 |
| Harami / Harami Cross | clear trend either direction | 0.30 |
| Doji, Spinning Top, Dragonfly, Gravestone | none (informational) | — |

Patterns failing trend validation are **dropped before scoring**.

---

## 4. PATTERN LIBRARY — EXACT RULES

Notation: `C1` = oldest, `C2` middle, `C3` newest. `body(x)`, `up(x)`=bullish, `dn(x)`=bearish.

### 4.1 High-Priority Reversal

**Morning Star (3 bars)**
- Prior downtrend validated.
- `C1`: `dn`, `bodyAtr ≥ 0.6`.
- `C2`: `bodyAtr ≤ 0.25` (small body / doji-ish); `max(open,close)C2 < closeC1` ideally gap-down or overlap < 25% of C1 body.
- `C3`: `up`, `bodyAtr ≥ 0.6`, `closeC3 ≥ midpoint(C1.open, C1.close)` (close into upper half of C1).
- Bonus: `volume(C3) > volMA × 1.2`.

**Evening Star** — mirror of Morning Star (prior uptrend, C1 bullish strong, C2 small, C3 bearish closing into lower half of C1).

**Abandoned Baby (3 bars, rare/high-value)**
- Morning/Evening Star geometry PLUS true gap on both sides of C2 (`C2.high < min(C1.low, C3.low)` for bullish; mirror for bearish) AND C2 is a doji (`bodyPct ≤ 0.1`).

**Three White Soldiers (3 bars)**
- Prior downtrend OR pullback ≥ 3 red bars inside uptrend.
- All three bullish; each `bodyAtr ≥ 0.6` and `bodyPct ≥ 0.6`.
- `openC2 ∈ [C1.open, C1.close]` and `openC3 ∈ [C2.open, C2.close]` (each opens inside prior body — no large gaps).
- `closeC1 < closeC2 < closeC3` (rising closes).
- Each upper wick `≤ 30%` of its range (no exhaustion wicks).
- Reject if any candle's range > 2× ATR (overextension / single-bar spike, not "soldiers").

**Three Black Crows** — mirror.

**Bullish Kicker (2 bars)**
- `C1` bearish, `bodyAtr ≥ 0.5`.
- `C2` bullish, **gaps up above C1.open** (`openC2 > C1.open`) and `bodyAtr ≥ 0.6`.
- No trend prerequisite, but score higher when after a downtrend.

**Bearish Kicker** — mirror with gap-down below C1.open.

### 4.2 Medium-Priority Reversal

**Bullish Engulfing (2 bars)**
- Prior downtrend.
- `C1` bearish, `bodyAtr ≥ 0.25`.
- `C2` bullish, `bodyC2 ≥ 1.3 × bodyC1`, `openC2 ≤ closeC1`, `closeC2 ≥ openC1`.
- Reject when `bodyC1` is essentially zero (doji); use 2-bar engulfing of last non-doji bar instead.

**Bearish Engulfing** — mirror.

**Three Inside Up (3 bars)**
- Prior downtrend.
- `C1`: bearish, `bodyAtr ≥ 0.6`.
- `C2`: bullish Harami inside `C1` body (`openC2 > closeC1` AND `closeC2 < openC1`, body fully inside).
- `C3`: bullish, `closeC3 > openC1` (closes above C1's open, confirming).

**Three Inside Down** — mirror.

**Three Outside Up (3 bars)**
- Prior downtrend.
- `C1`: bearish small/medium body.
- `C2`: bullish that engulfs `C1` (Bullish Engulfing rules).
- `C3`: bullish, `closeC3 > closeC2`.

**Three Outside Down** — mirror.

**Piercing Line (2 bars)**
- Prior downtrend.
- `C1`: bearish, `bodyAtr ≥ 0.6`.
- `C2`: bullish; `openC2 < C1.low` (or at least < closeC1); `closeC2 > midpoint(C1)` and `closeC2 < openC1`.

**Dark Cloud Cover** — mirror.

### 4.3 Lower-Priority (single-candle)

**Hammer**
- Prior downtrend, `trendStrength ≥ 0.35`.
- `lowerWick ≥ 2 × body`, `upperWick ≤ 0.25 × body`, `bodyPct ≤ 0.35`, `rangeAtr ≥ 0.8`.
- Close in upper third of range.

**Inverted Hammer** — same body geometry inverted, prior downtrend.

**Shooting Star** — mirror of Inverted Hammer, prior uptrend.

**Hanging Man** — mirror of Hammer, prior uptrend.

**Harami / Harami Cross**
- `C2` body fully inside `C1` body; `bodyC2 ≤ 0.5 × bodyC1`; opposite color (Cross requires `C2` doji).
- Require clear trend (`trendStrength ≥ 0.30`); suppress in ranges.

**Tweezer Top/Bottom**
- Two bars with matching highs (top) or lows (bottom) within `0.1 × ATR`; opposite colors; after trend.

### 4.4 Informational (hidden in Balanced)

**Doji** — `bodyPct ≤ 0.05` AND `rangeAtr ≥ 0.6` (filters flat low-volatility bars that aren't meaningful dojis).
**Dragonfly Doji** — Doji with `upperWick ≤ 0.05 × range`.
**Gravestone Doji** — Doji with `lowerWick ≤ 0.05 × range`.
**Spinning Top** — `bodyPct ≤ 0.30`, both wicks ≥ body, `rangeAtr ≥ 0.6`.

> **Doji over-detection fix:** previous engine triggered on micro-bars. New rule requires `rangeAtr ≥ 0.6` so dojis only count when the bar has meaningful range relative to recent volatility.

---

## 5. CONFIDENCE SCORING (0–100)

```
score = 100 × Σ(weight_i × factor_i),  factors ∈ [0,1]
```

| Factor | Weight | Definition |
|---|---|---|
| Trend Context | 0.22 | `trendStrength` matched to pattern direction (0 if mismatch — pattern already dropped) |
| Pattern Quality | 0.20 | geometric fit: how cleanly ratios meet thresholds (e.g. engulfing ratio capped at 2.0 → 1.0) |
| Pattern Completion | 0.15 | for 3-bar: depth of C3 close into C1 (Morning/Evening Star, 3 Inside, 3 Outside) |
| Volume Confirmation | 0.13 | `clamp((volRatio − 1) / 1.5, 0, 1)` on the confirming bar |
| Volatility Context | 0.10 | reward `vol = normal`; penalize `low` (×0.5) and `high` (×0.7) |
| S/R Context | 0.10 | proximity (≤0.5 ATR) of pattern low/high to swing pivot or round number |
| MTF Alignment | 0.10 | trend on next-higher TF agrees with pattern direction (1.0 agree, 0.5 neutral, 0.0 oppose) |

Bands: **A ≥ 85**, **B 70–84**, **C 55–69**, **D < 55**.

---

## 6. PATTERN HIERARCHY (suppression)

Each detected pattern carries `bars: Set<barIndex>` and a `priority` from this table:

| Priority | Patterns |
|---|---|
| 100 | Abandoned Baby (any) |
| 95  | Morning Star, Evening Star |
| 92  | Three White Soldiers, Three Black Crows |
| 88  | Bullish Kicker, Bearish Kicker |
| 80  | Three Outside Up/Down |
| 78  | Three Inside Up/Down |
| 72  | Bullish/Bearish Engulfing |
| 68  | Piercing Line, Dark Cloud Cover |
| 60  | Hammer, Shooting Star, Inverted Hammer, Hanging Man |
| 55  | Tweezer Top/Bottom |
| 50  | Harami / Harami Cross |
| 30  | Spinning Top |
| 20  | Doji / Dragonfly / Gravestone |

**Suppression rule:** sort detections by `priority DESC, confidence DESC`. Walk the list; for each kept pattern mark its bars as "claimed". A later (lower-priority) pattern is **dropped** if **any** of its bars is already claimed AND its priority < kept pattern's priority.

Examples enforced:
- Morning Star (bars n−2,n−1,n) suppresses any Doji/Hammer/Engulfing/Harami on those bars.
- Three White Soldiers suppresses internal Bullish Engulfing between C1–C2 or C2–C3, and any Marubozu/Doji labels on the three bars.
- Three Outside Up suppresses the inner Bullish Engulfing (which is a subset by definition).

---

## 7. CONFLICT RESOLUTION (same bar, same priority)

When two patterns share bars at equal priority:

1. Higher **confidence** wins.
2. If within 3 confidence points, prefer **bullish/bearish over neutral**.
3. If still tied, prefer the one with **more bars** (3 > 2 > 1).
4. Final tiebreak: more recent C-bar wins.

A bar can belong to **at most one displayed pattern**.

---

## 8. FALSE-POSITIVE FILTERS (hard gates, applied before scoring)

A candidate is rejected if **any** holds:

- `rangeAtr < 0.4` on the decisive/confirming bar (dead bar).
- `atr14 / price < 0.0005` (illiquid / flat instrument).
- Any required gap is missing where the pattern definition demands one.
- Trend prerequisite fails (§3).
- For multi-bar patterns, total span range < `0.8 × ATR` (compressed, not meaningful).
- For 3-bar reversals, `bodyAtr(C3) < 0.5` (no confirmation).
- For Three Soldiers/Crows, any wick > 40% of range (exhaustion).
- Confidence below preset threshold (§10).

---

## 9. LABEL SYSTEM (adaptive renderer)

Anchor: the **confirming bar** (last bar of pattern). Marker placed above bar (bearish) or below bar (bullish); neutral patterns above/below by space.

**Zoom tiers** (pixels per bar):

| Zoom | px/bar | Label form |
|---|---|---|
| Far | < 4 | colored dot only (▲ green / ▼ red / ◆ gray) |
| Mid | 4–10 | short code: `MStar`, `EStar`, `3WS`, `3BC`, `BEng`, `SEng`, `3IU`, `3ID`, `3OU`, `3OD`, `Ham`, `SStar`, `Pierce`, `DCC`, `Kick↑`, `Kick↓`, `AB↑`, `AB↓` |
| Near | > 10 | full name + confidence: `Morning Star · 87` |

Tier A patterns get a small star glyph (★) prepended.

**Anti-overlap:** group labels per bar; if two markers would visually collide (< 14px), stack vertically with 2px gap; if > 3 stack on same bar, collapse into a single "▲3" badge that expands on tap to a list.

For 3-bar patterns also draw a thin translucent bracket spanning C1→C3 at the marker's edge (1px, color-matched, 30% opacity) so the user sees the formation extent.

---

## 10. PRESETS

| Preset | Confidence Min | Visible Patterns | Max Visible (per viewport) |
|---|---|---|---|
| **Balanced (default)** | 70 | Morning Star, Evening Star, 3 White Soldiers, 3 Black Crows, Bullish/Bearish Engulfing, Hammer, Shooting Star | 10 |
| **Advanced** | 50 | All except pure informational (Doji / Dragonfly / Gravestone / Spinning Top hidden unless toggled) | 20 |
| **Expert** | 0 | Every detection, including informational | unlimited (still capped at 40 to protect render) |

Balanced also: hide informational, hide Harami, hide Tweezer, hide Inverted Hammer/Hanging Man (kept for Advanced).

**Viewport cap selection:** when over cap, drop lowest-priority then lowest-confidence first, scoped to the visible bar range.

---

## 11. PATTERN DETAILS CARD (bottom sheet on tap)

Sections:
1. **Header** — icon, full name, confidence chip (A/B/C/D), bullish/bearish/neutral tag.
2. **Why Detected** — bullet list of the rules that passed (auto-generated from the rule trace), e.g. "Closed 62% into C1 body", "Volume 1.8× average", "After 7-bar downtrend".
3. **Trend Context** — prior trend direction + strength bar.
4. **Volume Context** — volume vs 20-MA sparkline (3 bars).
5. **Reliability Estimate** — historical hit-rate band for the pattern on this TF (static table; see §14).
6. **How Traders Use It** — one paragraph, plain English.
7. **Educational Note** — beginner explanation with a tiny inline diagram.

Compliance footer: "AI Insight · Observational. Not advice." No buy/sell/target/SL wording (per Core memory).

---

## 12. PERFORMANCE

- Single pass over candles with rolling buffers (ATR, EMA, volMA).
- Detectors short-circuit: cheapest rejects first (size/ATR gates) before geometry.
- Memoize results keyed by `(symbol, timeframe, lastClosedBarTime, presetVersion)`.
- Only re-scan the **last 5 bars** on streaming tick updates; full rescan only on bar close or TF/symbol change.
- Render layer throttled to 250ms during pan/zoom; label layout uses an R-tree for overlap checks.
- Target: <15ms full scan / <3ms incremental on 1k bars.

---

## 13. ANALYTICS

Events (no PII):
- `pattern_detected` { pattern, tf, confidence, tier, symbol }
- `pattern_viewed`   { pattern, tf, confidence }   — when card opens
- `pattern_clicked`  { pattern, tf }
- `pattern_alert_triggered` { pattern, tf }
- `pattern_used_for_trade`  { pattern, tf }       — fired from Simulate flow when a position is opened within 3 bars of detection

Aggregations (local + cloud, anonymized) feed the **Reliability Estimate** table over time.

---

## 14. RELIABILITY TABLE (seed values, refined by analytics)

| Pattern | Seed reliability (next 5 bars, with trend confirm) |
|---|---|
| Abandoned Baby | High (≈70–75%) |
| Morning/Evening Star | High (≈65–72%) |
| 3 White Soldiers / 3 Black Crows | High (≈63–70%) |
| Kicker | High (≈62–68%) |
| 3 Outside Up/Down | Med-High (≈60–66%) |
| 3 Inside Up/Down | Med (≈55–62%) |
| Engulfing | Med (≈55–62%) |
| Piercing / Dark Cloud | Med (≈52–58%) |
| Hammer / Shooting Star | Med-Low (≈50–58%) |
| Harami | Low-Med (≈48–55%) |
| Tweezer | Low-Med (≈48–54%) |
| Doji / Spinning Top | Informational |

---

## 15. EDGE CASES

- **Gaps on 24/7 markets (crypto):** treat absence of gap as neutral, don't reject; for Abandoned Baby still require true gap (rare).
- **Sessions with low ATR (pre-open):** ATR floor of `0.0005 × price`; below that, suppress all detections.
- **Wick-only bars (no body):** treat as doji only if `rangeAtr ≥ 0.6`.
- **Holiday gaps:** ignore for trend computation (use bar index, not calendar time).
- **Last bar is forming:** patterns ending on the live bar are tagged `provisional`, rendered at 60% opacity, excluded from alerts until close.

---

## 16. FUTURE IMPROVEMENTS

1. ML re-ranker trained on labeled historical outcomes to refine confidence per symbol/TF.
2. Adaptive thresholds per asset class (crypto vs equity vs FX) learned from realized volatility.
3. Pattern-chain detection (e.g. "Morning Star → BOS within 3 bars").
4. Confluence overlay with SMC (sweep + Morning Star = Tier-A confluence badge).
5. User-tunable per-pattern visibility in Advanced settings.
6. Backtesting hook: feed `pattern_detected` events into Backtest engine to compute live hit-rate per symbol.

---

## DELIVERABLES (when "build it" is given)

Files to touch:
- `src/lib/candlestickContext.ts` (new) — ATR/EMA/trend/vol pre-compute.
- `src/lib/candlestickPatterns.ts` (rewrite) — detectors per §4.
- `src/lib/candlestickPipeline.ts` (new) — validation → scoring → hierarchy → conflict → filters → preset cap.
- `src/lib/candlestickTypes.ts` — `PatternHit { id, name, code, priority, bars[], direction, confidence, tier, reasons[], provisional }`.
- `src/lib/candlestickRenderer.ts` — zoom-tier labels, brackets, anti-overlap, stacked badge.
- `src/components/patterns/PatternDetailsSheet.tsx` — §11 card.
- `src/hooks/usePatternAnalysis.ts` — memoization + incremental rescan.
- Preset wiring in existing pattern settings UI (Balanced / Advanced / Expert + thresholds).

No backend changes required. Reliability table is a static JSON seed; analytics events reuse the existing logger.

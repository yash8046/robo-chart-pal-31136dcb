# Candlestick Intelligence Engine v3 — Redesign Specification

> Goal: stop scoring **shapes**, start scoring **behavior**. The engine must answer *"Does this pattern actually matter right now?"* — not *"Does this candle match a textbook?"*

---

## 1. Architecture Overview

```text
                ┌──────────────────────────────┐
   OHLC ─────►  │  Context Engine (pre-compute)│
   SMC  ─────►  │  trend • structure • S/R •   │
   MTF  ─────►  │  volume • volatility • MTF   │
                └──────────────┬───────────────┘
                               ▼
                ┌──────────────────────────────┐
   Shape  ───►  │   Pattern Detector (raw)     │
                └──────────────┬───────────────┘
                               ▼
                ┌──────────────────────────────┐
                │  Dual Scoring                │
                │   • Confidence (form)        │
                │   • Trading Relevance (now)  │
                └──────────────┬───────────────┘
                               ▼
                ┌──────────────────────────────┐
                │  Filter → Priority → Display │
                │  Follow-through tracker      │
                │  Insight Panel + AI Explain  │
                └──────────────────────────────┘
```

The detector becomes a **dumb shape recognizer**. All intelligence lives in the Context Engine and Scoring layer.

---

## 2. Context Engine

Pre-computed once per bar; cached. Every detected pattern is annotated with a `Context` object.

### 2.1 Trend Context (`trendCtx`)
- Inputs: EMA20/50/200 stack, ADX(14), slope of EMA50, swing structure (HH/HL vs LH/LL over last 20 bars).
- Output:
  - `direction`: up / down / range
  - `strength`: 0–1 (ADX normalized 0→15=0, 25=0.6, 40+=1)
  - `maturity`: bars since trend start (used to detect "exhausted" trends → reversal-friendly)

### 2.2 Market Structure Context (`structureCtx`) — from SMC pipeline
- `nearBOS`: distance (in ATR) to last Break of Structure
- `nearCHoCH`: distance to last Change of Character
- `insideOB`: bar sits inside an unmitigated Order Block (bullish/bearish)
- `afterSweep`: liquidity sweep occurred within last 3 bars in same direction as pattern bias
- `insideFVG`: bar inside a Fair Value Gap

### 2.3 S/R Context (`srCtx`)
- Levels from: swing highs/lows (last 200 bars), round numbers, prior day H/L, VWAP if available.
- Output: `nearestLevelDistanceATR`, `levelStrength` (touch count, age), `levelSide` (support/resistance relative to pattern bias).

### 2.4 Volume Context (`volCtx`)
- Baseline: SMA20 of volume.
- `volumeRatio = vol / SMA20`.
- Buckets: low (<0.7), normal (0.7–1.3), high (1.3–2), spike (>2).
- If volume unavailable → `unknown` → contributes neutral 0.5 (not zero — prevents starvation).

### 2.5 Volatility Context (`volaCtx`)
- ATR(14) Wilder, normalized vs ATR SMA50 → `volaRegime` (compressed / normal / expanded).
- Pattern body must clear a minimum `bodyATR` ratio per pattern (rejects "dead bars").

### 2.6 Multi-Timeframe Context (`mtfCtx`)
- Resample current TF → next-higher TF (1m→5m, 5m→15m, 15m→1H, 1H→4H, 4H→1D).
- Compute HTF trend direction + EMA stack.
- `mtfAligned`: pattern bias matches HTF trend → boost; opposes → penalty (unless near major HTF S/R = reversal context, then neutral).

---

## 3. Pattern Detector (unchanged responsibility)

Only outputs raw shape hits with: pattern id, bars, bias, body/wick metrics. No filtering, no scoring.

---

## 4. Dual Scoring Model

### 4.1 Confidence (0–100) — *how well the pattern formed*

| Factor                | Weight | Source                                         |
|-----------------------|-------:|------------------------------------------------|
| Pattern Quality       | 30%    | body/wick ratios, symmetry, completion         |
| Trend Context         | 20%    | trendCtx.strength × directional fit            |
| S/R Context           | 15%    | proximity (ATR) × level strength               |
| Structure Context     | 15%    | OB/CHoCH/BOS/sweep proximity                   |
| Volume Context        | 10%    | volumeRatio mapped to 0–1                      |
| MTF Context           | 10%    | alignment score                                |

Each factor returns 0–1, weighted sum × 100. Volume `unknown` = 0.5.

### 4.2 Trading Relevance (0–100) — *should a trader care right now?*

Different weights — emphasizes **actionability**, not form:

| Factor                | Weight |
|-----------------------|-------:|
| Structure Context     | 25%    |
| S/R Context           | 25%    |
| Trend Context         | 15%    |
| MTF Alignment         | 15%    |
| Volume Context        | 10%    |
| Pattern Priority Tier | 10%    |

Relevance multipliers (clamped 0–100):
- Inside unmitigated OB aligned with bias: ×1.25
- After liquidity sweep aligned with bias: ×1.20
- At HTF S/R: ×1.15
- Counter-trend with no structure backing: ×0.5
- Isolated Doji / Spinning Top in range: ×0.3

### 4.3 Reliability Bucket
Derived from `min(confidence, relevance)`:
- ≥85 Very Strong
- 70–84 Strong
- 55–69 Moderate
- <55 Weak (hidden by default)

---

## 5. SMC Integration Rules (critical)

Boosts / penalties applied **before** clamping:

| Condition                                                                 | Δ Confidence | Δ Relevance |
|---------------------------------------------------------------------------|-------------:|------------:|
| Bullish pattern inside bullish OB                                         | +12          | +18         |
| Bullish pattern after bullish liquidity sweep (last 3 bars)               | +10          | +15         |
| Bullish pattern after bullish CHoCH (last 5 bars)                         | +8           | +12         |
| Bullish pattern inside bullish FVG                                        | +5           | +8          |
| Pattern bias opposes HTF trend AND no structure context                   | −15          | −25         |
| Pattern in mid-range, no OB/sweep/level within 1.5 ATR                    | −10          | −20         |
| Mirror rules for bearish.                                                 |              |             |

Stacking cap: total SMC boost ≤ +25 confidence / +35 relevance.

---

## 6. Follow-Through Validation

Tracks the next **N bars** after each pattern (N = 3 for ≤15m, 5 for ≥1H).

For each completed pattern, record:
- `outcome`: success / fail / neutral
  - success: price moved ≥ 1 ATR in pattern direction without breaching pattern invalidation (low of hammer, high of shooting star, etc.)
  - fail: invalidation breached
  - neutral: neither within window
- `mfe` (max favorable excursion) and `mae` (max adverse) in ATR units.

Stored per `(pattern_id, contextBucket)` in a rolling 500-event ring buffer (localStorage).
A `historicalEdge` (0–1) feeds back into Trading Relevance as a small multiplier (×0.9–×1.1) once ≥20 samples exist for that bucket. This makes the engine **learn** which patterns work in this user's instruments.

---

## 7. Signal Priority Tiers

| Tier | Patterns                                                                 | Default Visibility |
|------|--------------------------------------------------------------------------|--------------------|
| P1   | Morning/Evening Star, 3 White Soldiers, 3 Black Crows, Bull/Bear Engulfing, Hammer, Shooting Star | Always (if passes filter) |
| P2   | Harami, Tweezer Top/Bottom, Piercing Line, Dark Cloud Cover, Kickers     | Visible when zoomed in (≤200 bars in view) |
| P3   | Doji, Spinning Top, Marubozu, Inside/Outside bars                        | Only in Pattern Panel or on tap |

Conflict resolution unchanged (larger formation suppresses children).

---

## 8. Chart Display Rules

- **Balanced preset (default):**
  - Show only if `Relevance ≥ 75` AND `Confidence ≥ 70`
  - P3 patterns hidden entirely
  - Max **8** visible markers in current viewport, recency-weighted
  - Isolated Dojis / Spinning Tops never shown
- **Standard preset:** Relevance ≥ 60, Confidence ≥ 55, max 14, P3 hidden on chart but in panel.
- **Advanced preset:** Relevance ≥ 40, Confidence ≥ 40, max 24, all tiers visible.
- Marker style encodes reliability: ★ Very Strong, ● Strong, ○ Moderate. Color = bias.

---

## 9. Pattern Insights Panel (on tap)

```text
┌─────────────────────────────────────────────┐
│  Bullish Engulfing            ★ Very Strong │
│  Confidence 86 • Relevance 92               │
│  Bias: Bullish                              │
├─────────────────────────────────────────────┤
│  Trend         Downtrend, mature (28 bars)  │
│  Structure     Inside bullish OB • Sweep ✓  │
│  S/R           At support 24,180 (4 touches)│
│  Volume        1.8× avg (high)              │
│  HTF (1H)      Bullish — aligned            │
├─────────────────────────────────────────────┤
│  Why it matters                             │
│  Price swept sellside liquidity into a      │
│  bullish order block and reversed with      │
│  above-avg volume. HTF trend supports.      │
├─────────────────────────────────────────────┤
│  Educational                                │
│  A Bullish Engulfing forms when…            │
│                                             │
│  Historical edge (this symbol): 64% (n=31)  │
└─────────────────────────────────────────────┘
```

No buy/sell language. Bias only. Complies with AI Regulatory rules.

---

## 10. AI Explanation Engine

Template-driven, deterministic for speed; LLM fallback only when user requests "Explain more".

Template slots: `{pattern}`, `{trendPhrase}`, `{structurePhrase}`, `{srPhrase}`, `{volumePhrase}`, `{mtfPhrase}`.

Examples:
- *Strong:* "Strong Bullish Engulfing after a liquidity sweep inside a bullish order block. Above-average volume and aligned HTF trend support the bullish bias."
- *Weak:* "Bullish Engulfing in mid-range with no nearby structure or volume confirmation. Bias is weak."

All output ends with the required *AI Insight — observational, not advice* disclosure.

---

## 11. Performance Optimization

- Context Engine computes incrementally — only last bar recomputed on tick.
- ATR / EMA / volume baselines stored as ring buffers (O(1) update).
- MTF resampling cached per `(symbol, htfTimeframe)` with 60s TTL.
- SMC features reused from existing `smcSweepPipeline` — no duplicate work.
- Detector + scoring run inside a single pass over `recentWindow` (320 bars) for viewport; full history scored lazily when user scrolls.
- Marker diffing: only re-emit changed markers to lightweight-charts.

Target: <8ms per update on a 5-year daily series, <2ms on intraday tick.

---

## 12. Analytics & Telemetry (privacy-preserving, local)

Per user (localStorage, opt-out in settings):
- pattern_id → {shown, tapped, success, fail, neutral}
- Used to surface "Your most reliable patterns" in the Pattern Panel.
- Never sent server-side unless user enables cloud sync.

---

## 13. Compliance Guardrails (hard rules)

- No "buy", "sell", "enter", "exit", "target", "stop loss" in any AI/Insight string.
- Only **BULLISH BIAS / BEARISH BIAS / NEUTRAL** allowed.
- All cards carry "AI Insight — observational, not advice".
- Educational tooltips explicitly state past performance ≠ future results.

---

## 14. Migration Plan

1. Extend `Context` type in `smcTypes.ts` with structure/SR/MTF fields.
2. Add `contextEngine.ts` (pure functions, no rendering).
3. Refactor `candlestickPatterns.ts`:
   - Strip scoring → return raw hits + metrics.
   - New `scorePattern(hit, ctx) → { confidence, relevance, reliability }`.
4. Add `followThroughTracker.ts` (ring buffer + localStorage).
5. Update `Pattern Insights` sheet UI (new fields, reliability stars).
6. Update presets in chart settings (Balanced / Standard / Advanced).
7. Add unit tests with fixture bars per pattern × per context bucket.

---

## 15. Future Enhancements

- Per-symbol adaptive thresholds via Bayesian update on follow-through outcomes.
- Pattern clusters: detect 2+ confluent patterns within 3 bars → "Confluence Zone" label.
- Volume profile context (POC/VAH/VAL) when intraday volume exists.
- Order-flow context (delta, CVD) for crypto via Binance trades stream.
- User-tunable factor weights in Advanced settings.
- "Replay mode": step through historical patterns with their then-current context to learn.

---

## Success Criteria

- ≥60% of shown patterns have follow-through `success` within N bars on backtest sample.
- ≤8 markers visible per viewport in Balanced preset.
- Zero isolated Doji/Spinning Top labels on chart in Balanced.
- User-reported "signal trust" score (in-app survey) trends up release-over-release.
- Engine feels like a **decision-support analyst**, not a shape scanner.

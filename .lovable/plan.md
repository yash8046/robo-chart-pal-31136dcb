# AI Analysis Scoring Engine — Redesign Spec (v3)

Single source of truth for the **bias verdict**, **factor breakdown**, **multi-timeframe table**, **sentiment panel**, **invalidation block** and **data-quality warnings** shown on stock/crypto detail pages.

Implemented in `src/lib/analysis/confidenceEngine.ts` (engine) + `src/lib/analysis/types.ts` (schema) + `src/lib/technicalIndicators.ts` (`calcDMI` helper).

---

## 1. Diagnosed Problems → Required Fixes

| # | Defect | Fix |
|---|---|---|
| 1 | ADX cited as bearish evidence while also labelled "strength only, no direction" | Replace standalone `ADX` factor with **Directional Trend-Strength**: compute `+DI`, `−DI`, `ADX` via Wilder smoothing; direction = `sign(+DI − −DI)`; magnitude = `ADX × scale(0..1)`. ADX never appears as a directional factor anywhere — only as a confidence multiplier on the directional component and as a neutral *qualifier* line in the UI. |
| 2 | Regime label ("trending up") contradicts headline ("BEARISH") | Trend factor score and regime label come from **one** function `computeTrendRegime(candles)`. Regime label is a pure mapping of that single signed score. |
| 3 | Volume factor scored −30 while UI admits data-feed gap | Introduce **Data-Quality Gates** that *exclude* a factor from scoring (re-normalize remaining weights) when its inputs are unreliable. Excluded factor → `score=null, contributing=false`, surfaced as a warning. |
| 4 | Volatility double-counted (bearish narrative + neutral factor) | Volatility is **never** a directional factor. It modulates final confidence only (caps + penalty when high vol w/o trend) and appears once as a neutral context line. Narrative copy may not cite volatility as bullish/bearish evidence. |
| 5 | No actionable layer | Every verdict ships an **Invalidation Block**: `priceInvalidation` (last swing high if bearish / low if bullish) + `indicatorInvalidation` (e.g. `+DI > −DI cross` or `RSI(14) reclaims 50`). Observational wording only. |
| 6 | One-size-fits-all weights | Three weight tables: `IN_EQUITY`, `US_EQUITY`, `CRYPTO`. Engine selects by `assetType + marketRegion`. |

---

## 2. Per-Factor Scoring (range −100..+100; signed)

### 2.1 Trend (single source of truth → also feeds regime label)
Inputs: EMA20, EMA50, EMA200 (or SMA fallback when history < 200).
- **Stack** `S_stack ∈ [−100,+100]`: `(upCount/total)*2 − 1` × 100, where upCount = `price > MAᵢ` count.
- **Cross** `S_cross`: `+1` if `EMA20>EMA50` else `−1`; `+1` if `EMA50>EMA200` else `−1`; average × 100.
- **Slope** `S_slope = clamp(((EMA50_now − EMA50_{-10}) / EMA50_{-10}) × 100 × 8, ±100)`.
- `Trend = clamp(0.55·S_stack + 0.25·S_cross + 0.20·S_slope)`.
- **Regime label** (single mapping; NEVER recomputed elsewhere):
  - `Trend > +30` → `trending up`
  - `Trend < −30` → `trending down`
  - else → `ranging`

### 2.2 Momentum
- `S_rsi`: linear `((RSI−50)/50)*100`; dead-zone 45..55 → ×0.4; RSI>75 dampened to `60 − (RSI−75)·1.5`; RSI<25 → `−60 + (25−RSI)·1.5`. RSI band metadata is preserved for the *RSI Band* row.
- `S_macd`: `sign(MACD−Signal)·50·0.6 + clamp(hist/(|MACD|+ε)·100)·0.4`.
- `S_roc`: `clamp(((close/close_{-10})−1)·100·4)`.
- `Momentum = clamp(0.40·S_rsi + 0.35·S_macd + 0.25·S_roc)`.

### 2.3 Directional Trend-Strength (replaces standalone ADX)
- Compute `+DI(14)`, `−DI(14)`, `ADX(14)` via Wilder.
- `dir = sign(+DI − −DI)`; `gap = (|+DI − −DI| / (+DI + −DI + ε)) × 100` → `[0..100]`.
- `adxMult = 0` if `ADX < 18`; linear 0→1 between 18..35; `1` if `ADX ≥ 35`; capped at `1.0`.
- `Directional = clamp(dir · gap · adxMult)`.
- UI: shown as a *single* row "Directional Trend (DMI)" — bullish bucket when `+DI > −DI` AND `ADX ≥ 18`, bearish when `−DI > +DI` AND `ADX ≥ 18`, neutral otherwise. The ADX strength label is shown as descriptive context on the SAME row, never as an independent factor.

### 2.4 Volume (gated by data quality)
- `RVol = vol_now / mean(vol_{-20..-1})`.
- `OBV slope` normalized over last 20 bars → `[−100, +100]`.
- `dir = sign(close_now − close_{-1})`.
- `Volume = clamp(0.5·clamp((RVol−1)·60)·dir + 0.5·OBV_slope)`.
- **Gate**: excluded when DataQuality.volumeReliable=false (see §8).

### 2.5 Market Structure
- Reuse `detectStrictSwings` from `smcSweepPipeline` (same fractal pivots as Liquidity Sweep).
- Counts HH, HL, LH, LL over last 50 bars.
- `Structure = clamp(((HH+HL) − (LH+LL)) / total × 80)`.
- Regime: `uptrend / downtrend / range / transition`.

### 2.6 Multi-Timeframe Alignment
- Per-TF trend score using §2.1.
- Dominant sign = sign of weighted sum (`TIMEFRAME_WEIGHTS`).
- Aligned-TF contribution uses diminishing returns `[1.0, 0.8, 0.6, 0.4, 0.3, 0.2, …]`.
- `MTF = clamp(weighted_sum / weighted_den)`.
- Per-timeframe label in MTF table comes from the **same** label-threshold function (`labelOf(score)`).

### 2.7 Sentiment (capped contribution, never dominant)
- `S_news`, `S_social`, `S_tech_implied` ∈ [−100,+100] from `ai-analysis` edge function.
- `Sentiment = clamp(0.50·S_news + 0.30·S_social + 0.20·S_tech_implied, ±60)` (hard clamp prevents dominance).
- Sub-scores are *displayed* in the Sentiment panel; only the blended value feeds the engine.

### 2.8 Market Context
- Equities: relative strength vs sector index / benchmark (NIFTY 50 for IN; SPY/QQQ for US) — 20-bar ROC delta normalized.
- Crypto: trend of total crypto-market cap (or BTC dominance delta for non-BTC pairs).
- `Context = clamp(rs_delta·6, ±100)`.

---

## 3. Asset-Class Weight Tables (must sum to 1.0)

| Factor | IN Equity | US Equity | Crypto | Justification |
|---|---:|---:|---:|---|
| Trend          | 0.28 | 0.30 | 0.32 | Trend reliable in all 3; slightly higher in crypto (24/7, fewer gaps). |
| Momentum       | 0.18 | 0.18 | 0.22 | Crypto momentum cleaner; equities suffer pre/post-market gaps. |
| Directional (DMI) | 0.12 | 0.12 | 0.10 | Slightly lower in crypto where ADX swings around extremes. |
| Volume         | 0.12 | 0.16 | 0.14 | US equities dominated by algos = cleaner volume; IN retail-heavy & delivery≠total; crypto exchange-reported but venue-fragmented. |
| Structure      | 0.14 | 0.10 | 0.12 | Indian equities respect S/R well (circuit limits + holiday gaps create cleaner pivots); US chops more around news. |
| Multi-Timeframe| 0.08 | 0.08 | 0.06 | Lower in crypto due to weekend-aligned drift. |
| Sentiment      | 0.04 | 0.04 | 0.02 | Crypto news manipulated → least weight. |
| Context        | 0.04 | 0.02 | 0.02 | IN: sector dispersion matters more; US: factor rotation; crypto: BTC dominance unreliable for majors. |

When a factor is **excluded** (data-quality gate), its weight is redistributed **proportionally** across remaining factors before computing `rawBias`. Excluded factors carry `score=null, contributing=false`.

---

## 4. Composite Score, Confidence, Labels

- `rawBias = Σ (factorScoreᵢ × normalizedWeightᵢ)` over **contributing** factors only.
- `confidence = baseCalibration(|rawBias|) + mtfBonus + sentimentAlignBonus − Σ penalties`.
  - `baseCalibration`: piecewise [0→35, 20→48, 40→58, 60→68, 80→78, 100→88].
  - Upper-range compression: `c>80 → 80 + (c−80)·0.75`.
  - Volatility caps: `high → ≤80`, `extreme → ≤72`.
  - Hard cap: `min(confidence, 95)`.
- Penalties (each subtracts pts; itemized in diagnostics):
  - Low ADX (<18) → −5; soft ADX (18–25) → −2.
  - ≥2 conflicting TFs → −5; 1 conflict → −2.
  - RVol < 0.8 (when volume IS contributing) → −3.
  - Neutral RSI 45–55 → −3.
  - Range / Transition structure → −4 / −2.
  - High vol w/o trend (|Trend|<30) → −5.
  - |rawBias| < 12 → −4.
- **Label thresholds** (single function `labelOf(rawBias) → Bias`):
  - `> +25` Strongly Bullish · `+8..+25` Bullish · `−8..+8` Neutral · `−25..−8` Bearish · `< −25` Strongly Bearish.
  - The **same** function labels the headline and every MTF table row.

---

## 5. Invalidation Layer

`invalidation = { price: {level, direction, condition}, indicator: {name, condition} }`
- **Price level**:
  - Bearish bias → last confirmed swing high (last 50 bars). Copy: `"A daily close above ₹X invalidates this bearish bias."`
  - Bullish bias → last confirmed swing low. Copy: `"A daily close below ₹X invalidates this bullish bias."`
  - Neutral → both nearest swing high *and* low ("Bias would shift bullish above ₹H or bearish below ₹L").
- **Indicator condition**: the simplest cross that would flip the directional factor.
  - Bearish: `+DI > −DI` AND `ADX ≥ 20`, or `RSI(14) reclaims 50`.
  - Bullish: `−DI > +DI` AND `ADX ≥ 20`, or `RSI(14) loses 50`.
- **Refresh rule**: invalidation level is recomputed every run UNLESS price is currently between the previous level and the prior-run close — in that case it stays *pinned* until actually breached, so the user sees a stable "watch this level" reference. (Pin tracked client-side per `symbol+timeframe`.)
- Labelling: every block carries `"Observational · Not a trade recommendation"`.

---

## 6. Multi-Timeframe Table Logic

- Numerator/denominator semantics for the per-TF mini-verdict: `<aligned_factors>/<contributing_factors>` where each TF runs the **same** factor engine on its own candles and `aligned_factors` = number of factors whose sign matches the per-TF rawBias sign.
- Header label ("tilting bearish" etc.) = `labelOf(weighted_sum_of_perTF_rawBias)` using `TIMEFRAME_WEIGHTS`.
- **Session handling**:
  - IN equity outside 09:15–15:30 IST → show stale-data badge `"Pre-market (closed) — last session's data"` AND drop intraday TFs (≤30m) from MTF computation.
  - US equity outside 09:30–16:00 ET → same treatment; pre/post excluded per pipeline.
  - Crypto → always live; no session badge.

---

## 7. Sentiment Panel Logic

- Sub-scores rendered: News / Social / Technical-Implied (each [−100..+100]).
- Headline selection: 5 most recent articles from edge function, filtered for ticker mention (symbol OR company name) within last 72h for equities, 24h for crypto. Generic sector pieces are demoted unless ticker is explicitly named.
- Graceful degradation:
  - No headlines → News block shows `"No symbol-specific news in window"`; sentiment factor excluded from scoring (re-normalize).
  - Stale (>24h newest) → `"Sentiment data stale"` badge; weight halved.

---

## 8. Data-Quality Gate System

Runs **before** scoring; outputs `DataQuality { gates: Gate[], warnings: string[], excludedFactors: Set }`.

| Gate | Detection | Action | Warning |
|---|---|---|---|
| Stale price | `now − lastCandle.time > 3× timeframe` | exclude Volume + Sentiment | `"Price feed appears stale (last update Xm ago)."` |
| Low RVol on liquid asset | `RVol < 0.05` AND `mean(vol_{-60..-20}) > liquidity floor` (equities only) | exclude Volume | `"Relative volume near zero on a liquid asset — likely a data-feed gap, not actual low liquidity."` |
| Zero vol with price move | `vol_now == 0 AND close ≠ open` | exclude Volume | `"Last bar shows movement with zero reported volume — data-feed gap."` |
| Insufficient history | `candles.length < 50` | exclude MTF, Structure | `"Insufficient history for full analysis (need ≥50 bars)."` |
| Holiday/session fallback | timeframe was downgraded by Yahoo fallback chain | annotate effective TF | `"Effective timeframe Y used (X unavailable due to market holiday)."` |
| Sentiment stale/missing | see §7 | exclude or halve Sentiment | see §7 |

When a factor is excluded, weights of remaining factors re-normalize: `wᵢ' = wᵢ / Σ w_{contributing}`.

---

## 9. Output JSON Schema (additive; breaks are flagged)

```ts
AnalysisOutput {
  marketStatus, weights, factorScores,
  factorContributing: Record<keyof FactorScores, boolean>,  // NEW
  weightsNormalized: FactorWeights,                          // NEW
  rawBias, finalConfidence, bias, confidenceLevel, riskLevel,
  diagnostics: {
    ...existing,
    plusDI: number, minusDI: number, dmiGap: number,         // NEW
    directionalTrend: number,                                // NEW (signed)
    regime: 'trending up'|'trending down'|'ranging',         // NEW (single source)
  },
  classified, dataQuality: {
    volumeReliable, warnings: string[],
    gates: Array<{name, triggered, action}>,                 // NEW
  },
  invalidation: {                                            // NEW
    price: { level: number, side: 'above'|'below', text: string } | null,
    indicator: { name: string, condition: string } | null,
    disclaimer: string,
  },
  mtfTable: Array<{                                          // NEW canonical form
    timeframe, rawBias, label, aligned: number, total: number, stale: boolean,
  }>,
  sentimentPanel: {                                          // NEW canonical form
    news: {score, label, headlines: string[], stale: boolean},
    social: {score, label, buzz: string},
    technicalImplied: {score, label},
    overall: {score, label},
    excluded: boolean,
  },
  deterministicCommentary, inputsHash, generatedAt,
  keyDrivers, riskFactors, commentary,
}
```

**Breaking changes**: `factorScores.technical` retained for back-compat but `directionalTrend` replaces ADX-as-factor; consumers reading `factorScores` should switch to the `factorContributing` mask before applying weights.

---

## 10. Self-Consistency Validation (assertions before return)

The engine asserts (and logs a `consistency_violation` event if any fails):
1. No factor with `contributing=false` may appear in `classified.bullish` or `classified.bearish`.
2. `diagnostics.regime` ↔ `factorScores.trend` sign must agree (`trending up ⇒ trend > 0`, `trending down ⇒ trend < 0`, `ranging ⇒ |trend| ≤ 30`).
3. Anything described in `classified` as "strength only" must live in `classified.neutral`. ADX is forbidden from `bullish`/`bearish` lists.
4. Headline `bias` must equal `labelOf(rawBias)`; every `mtfTable[i].label` must equal `labelOf(mtfTable[i].rawBias)`.
5. Excluded factors must appear in `dataQuality.warnings` exactly once.
6. Volatility may not appear in `deterministicCommentary` as a directional reason — only as a confidence qualifier.

---

## 11. Edge Cases

- **Illiquid symbol**: `RVol` gate or zero-vol gate triggers → Volume excluded; if Sentiment also missing → engine runs on trend+momentum+structure+DMI+MTF only.
- **Newly listed asset**: insufficient-history gate excludes Structure + MTF; commentary explicitly notes "limited history".
- **Market holiday (Yahoo fallback)**: effective TF annotated; MTF rows for missing TFs omitted with badge.
- **Extreme volatility**: confidence capped 72; high-vol-w/o-trend penalty; invalidation level widened to 1.5× ATR-buffer beyond swing pivot.
- **All factors excluded**: return `bias = NEUTRAL`, `finalConfidence ≤ 40`, single warning `"Insufficient reliable data for analysis."`.

---

## 12. Future Enhancements
- **IN equities**: ingest FII/DII flow + delivery-volume % as additional Volume sub-signal.
- **US equities**: options-flow (put/call ratio, gamma exposure) feeding Sentiment-Implied.
- **Crypto**: on-chain (exchange net-flow, funding rate, open interest delta) feeding Volume + Context.
- **Adaptive weights**: per-symbol calibration based on which factors historically predicted next-N-bar moves best.
- **Confidence regression**: log every (factorScores, outcome) tuple and fit isotonic calibration for the base curve.

---

## 13. Build Order
1. `calcDMI` in `technicalIndicators.ts` returning `{plusDI[], minusDI[], adx[]}`.
2. Extend `types.ts` with new fields (above).
3. Add asset-class weight tables + selector.
4. Refactor engine:
   - Single `computeTrend(candles)` returning `{score, regime}`.
   - New `directionalTrendFactor(candles)` using DMI.
   - Data-quality gate runner + weight re-normalization.
   - Invalidation builder using swing pivots.
   - Self-consistency asserter.
5. Rewire `useAIAnalysis` / `useStockAIAnalysis` to pass `assetType + marketRegion` and consume `mtfTable`, `sentimentPanel`, `invalidation`.
6. UI: add Invalidation card + data-quality warnings strip on stock/crypto detail pages.

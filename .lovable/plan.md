# Institutional-Grade AI Analysis Engine Redesign

## Goal
Replace the current AI-generated confidence model with a **deterministic, code-driven confidence engine**. The LLM (Gemini) is demoted to a pure **explanation layer** — it never produces numbers.

Compliance is preserved: outputs remain observational (BULLISH / BEARISH / NEUTRAL BIAS), no buy/sell recommendations, no targets, no stop losses (per project core rules).

---

## Architecture

```text
Market Data (Yahoo / Binance)
        │
        ▼
┌──────────────────────────────────────────┐
│  Deterministic Scoring Pipeline (TS)     │
│  ──────────────────────────────────────  │
│  1. Indicator Engine   (existing, reuse) │
│  2. Trend / MA Engine                    │
│  3. Momentum Engine    (RSI/MACD/Stoch)  │
│  4. Volatility Engine  (ATR/BB/HV)       │
│  5. Volume Engine      (RVOL/OBV)        │
│  6. Market Structure   (HH/HL/LH/LL)     │
│  7. Multi-Timeframe    (weighted align)  │
│  8. Market Context     (index/BTC)       │
│  9. Market Session     (open/closed)     │
│ 10. Sentiment Engine   (news/social)     │
└────────────────┬─────────────────────────┘
                 ▼
        Confidence Engine
        (weighted, calibrated, stable)
                 ▼
        AI Explanation Layer (Gemini)
        — text only, no numbers
                 ▼
                UI
```

---

## Files

### New
- `src/lib/analysis/trendEngine.ts` — MAs, golden/death cross, dynamic S/R
- `src/lib/analysis/momentumEngine.ts` — RSI, StochRSI, MACD, ROC, divergence
- `src/lib/analysis/volatilityEngine.ts` — ATR, BB width, HV, compression/expansion
- `src/lib/analysis/volumeEngine.ts` — RVOL, OBV, accumulation/distribution
- `src/lib/analysis/structureEngine.ts` — swing HH/HL/LH/LL, breakouts, S/R zones
- `src/lib/analysis/multiTimeframeEngine.ts` — runs subset of engines on 5m/15m/1H/4H/1D/1W, weighted alignment
- `src/lib/analysis/marketContextEngine.ts` — NIFTY/SPX/BTC dominance context
- `src/lib/analysis/marketSessionEngine.ts` — IN/US market state + crypto session
- `src/lib/analysis/sentimentEngine.ts` — wraps existing edge sentiment, clamped −100..+100
- `src/lib/analysis/confidenceEngine.ts` — **the deterministic core**; takes all sub-scores → final confidence + bias
- `src/lib/analysis/types.ts` — shared `FactorScore`, `EngineResult`, `AnalysisOutput`

### Edge function
- `supabase/functions/ai-explanation/index.ts` — **new**, text-only. Receives deterministic scores, returns ONLY: `summary`, `keyDrivers[]`, `riskFactors[]`, `commentary`. Temperature 0. Strips any numeric/percent/buy/sell tokens defensively.
- `supabase/functions/ai-analysis/index.ts` — kept for back-compat but no longer trusted for numbers. Bridge: server now computes deterministic scores client-side; this function only fills the explanation gap if migration incomplete.

### Modified
- `src/hooks/useStockAIAnalysis.ts` — call new pipeline; pass deterministic scores into UI; call `ai-explanation` for text
- `src/hooks/useAIAnalysis.ts` (crypto) — same migration
- `src/hooks/useTechnicalSummary.ts` — reuse new engines
- `src/lib/technicalIndicators.ts` — keep low-level math; remove ad-hoc confidence; expose pure indicator outputs
- `src/components/...` AI analysis cards — render new factor breakdown grid (Technical / MTF / Structure / Volume / Sentiment / Context scores → final confidence)

---

## Confidence Engine (deterministic)

Inputs (each normalized to **−100..+100**):
| Factor | Weight |
|---|---|
| Technical (trend+momentum) | 45% |
| Multi-Timeframe alignment  | 20% |
| Market Structure           | 10% |
| Volume                     | 10% |
| Sentiment                  | 10% |
| Market Context             |  5% |

Steps:
1. `rawBias = Σ(factor * weight)` ∈ [−100, +100]
2. `bias` = sign(rawBias) → BULLISH / BEARISH / NEUTRAL (deadzone ±8)
3. `magnitude = |rawBias|`
4. **Calibration curve** (piecewise) maps magnitude → confidence so distribution lands:
   - magnitude 0–10  → 45–55% (neutral)
   - 10–30 → 55–65%
   - 30–55 → 65–75%
   - 55–75 → 75–85%
   - 75–90 → 85–92%
   - 90–100 → 92–96% (exceptional, rare)
5. **MTF alignment boost**: if ≥5 timeframes agree, +3–5%; if conflicting HTFs, −5%.
6. **Volatility penalty**: extreme HV regime caps confidence at 80%.
7. **Stability layer**:
   - Round all sub-scores to integer.
   - Cache key = SHA-256 of `{symbol, timeframe, lastCandleTime, ohlcvHash, sentimentBucket}`.
   - TTL = market-aware (existing `getSmartTTL`).
   - Identical inputs → identical output (no LLM in the loop for numbers).

Multi-timeframe weights as spec'd (1m=1 … 1M=20).

---

## AI Explanation Layer

`supabase/functions/ai-explanation/index.ts`:
- Model: `google/gemini-2.5-flash`, `temperature: 0`, `topP: 0`
- Input: full deterministic score object + indicator snapshot + sentiment headlines
- Output schema (strict JSON):
  ```ts
  { summary: string, keyDrivers: string[3-5], riskFactors: string[3-5], commentary: string }
  ```
- **Post-processing guard**: regex-strip any `%`, digit sequences, and the words `buy|sell|long|short|target|stop`. If found → replace with neutral phrasing. Logged.
- Cache by deterministic-score hash → same scores = same explanation text.

---

## Market Session Engine

- Stocks IN: pre (9:00–9:15), open (9:15–15:30), post (15:30–16:00), closed, weekend, holiday (reuse `marketHolidayCheck.ts`).
- Stocks US: pre (4:00–9:30 ET), regular (9:30–16:00 ET), post (16:00–20:00 ET), closed, weekend.
- Crypto: Asian / European / US / Overlap based on UTC hour; always open.
- When closed → freeze to last completed candle, no live drift, label "Market Closed — last session data".

---

## Output Contract (shared with UI)

```ts
interface AnalysisOutput {
  marketStatus: 'open'|'closed'|'pre'|'post'|'weekend'|'holiday';
  factorScores: {
    technical: number;       // -100..+100
    multiTimeframe: number;
    structure: number;
    volume: number;
    sentiment: number;
    context: number;
  };
  weights: Record<keyof factorScores, number>; // shown to user
  finalConfidence: number;   // 0..100
  bias: 'BULLISH'|'BEARISH'|'NEUTRAL';
  confidenceLevel: 'Low'|'Moderate'|'High'|'Very High';
  riskLevel: 'Low'|'Medium'|'High';
  keyDrivers: string[];      // from AI explanation
  riskFactors: string[];     // from AI explanation
  commentary: string;        // from AI explanation
  inputsHash: string;        // for cache & debugging
  generatedAt: number;
}
```

UI shows a **factor-breakdown bar** (each factor with its weighted contribution) above the confidence gauge — making the score auditable.

---

## Compliance Guards (non-negotiable)

- Bias labels: `BULLISH BIAS` / `BEARISH BIAS` / `NEUTRAL BIAS` only.
- Explanation layer prompt explicitly forbids: buy, sell, long, short, enter, exit, target, stop loss, profit, guarantee.
- All foreign-asset prices/levels converted to INR via existing `getUsdToInrRate`.

---

## Validation

Add `src/test/confidenceEngine.test.ts`:
- Deterministic: same OHLCV in → identical output (run 50×).
- Stability: 1 candle change → confidence delta ≤ 5%.
- Distribution: synthetic strong-trend → 75–90%; chop → 45–55%; collapse → < 25%.
- MTF alignment: all aligned bullish → boost; conflicting → penalty.

Manual smoke test symbols: RELIANCE.NS, TCS.NS, INFY.NS, HDFCBANK.NS, ICICIBANK.NS, BTCUSDT, ETHUSDT, SOLUSDT, BNBUSDT.

---

## Rollout

1. Build engines + confidence core + tests.
2. Deploy `ai-explanation` edge function.
3. Migrate `useStockAIAnalysis` → new pipeline; keep old fallback for 1 release.
4. Migrate crypto `useAIAnalysis`.
5. Update AI analysis UI to show factor breakdown.
6. Delete legacy AI-confidence code paths after verification.

Scope is large (~12 new files, 2 edge fns, 4 hook rewrites, UI changes). Estimated multi-step implementation.

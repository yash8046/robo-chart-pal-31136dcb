# Algo Insight — F&O audit

Audited the live F&O page and its backend on `origin/lovable-sync` (latest). **Verdict: the F&O
module is high quality** — server-authoritative pricing, correct cash/P&L/margin math, good
edge-case handling, honest disclaimers. The real issues are a handful of minor bugs plus **data and
deploy gaps**, not architectural problems.

Scope: `src/pages/FnoMarketPage.tsx`, `src/components/fno/*`, `src/components/replay/*`,
`src/lib/fno/*`, `supabase/functions/_shared/{fno,options,replay}/*`.

---

## Findings (most actionable first)

| # | Severity | Area | Issue | Fix |
|---|---|---|---|---|
| 1 | **High (process)** | Deploy | `lovable-sync` is **19 commits ahead of `main`**. Lovable only reflects `main`, so every recent fix (replay BS pricing, lot sizes 65/30, volume label, Range bars, etc.) is **not live**. | Merge `lovable-sync` → `main` with a merge commit (no squash/rebase). |
| 2 | Low (UI) | Option chain | Spot marker + divider don't render when spot is **above every displayed strike**: `rows.findIndex(r => r.strike > spot)` returns `-1`, so `i === spotIndex` is never true. (`OptionChainTable.tsx`) | If `spotIndex === -1`, clamp it to `rows.length - 1` (or 0 if spot below all). |
| 3 | Low–Med (scale) | Positions | Each `PositionCard` calls `useFnoQuote(position.instrument)` → **one polling query per open position**. N positions in M instruments = up to N live polls. | Fetch the distinct instruments' quotes once in `FnoPositions` and pass each card its quote as a prop. |
| 4 | Low (accuracy) | Charges | Expiry settlement books **zero charges** (`reason === 'expiry' ? 0 : legCharges`), so exercised ITM options skip STT. (`ledger.ts closeFnoPosition`) | Optional: add STT (~0.125%) on exercised ITM intrinsic at expiry. It's a documented simplification — fine for paper, slightly optimistic P&L. |
| 5 | Low (UX) | Trade ticket | Bracket default SL/target are computed once and **don't re-invert when you flip Buy↔Sell** after they're set (`FnoTradeSheet` effect keyed `[type, side]` but only fills empty fields). | Recompute defaults on side change, or clear SL/target when side flips. |
| 6 | Low (UX/IA) | Navigation | Two F&O entry points still exist: `/fno` (landing → replay) and `/fno/market` (live). Fragmented. | The unified tabbed `<FnoPage>` in `docs/fno-build/00-OVERVIEW-and-UI-UX.md` resolves this. |

## Data limitations (correctly handled — not bugs)
- **No OI / PCR / Max Pain / volume.** There's no open-interest feed, so these are **hidden and
  disclosed** ("OI and volume are unavailable"), never faked. Correct.
- **Premiums are Black-Scholes model prices**, not exchange quotes; underlying may be delayed. Clearly
  disclaimed on the page and ticket. Correct.
- **Replay runs on synthetic sample data** until the historical dataset pipeline
  (`docs/fno-build/03-CHART-REPLAY.md`) is added. Labelled "Synthetic sample". Correct.

## Verified correct (checked, no action needed)
- **No double-fill.** The client `FnoOrderWatcher` (30s, market-hours + visibility gated) and the
  server order worker both evaluate resting orders, but the account commits under an **optimistic
  version check** and fills guard on `isActive(o)` + release `locked_amount` atomically — a second
  concurrent evaluation is dropped. Safe.
- **Cash / P&L math** in `ledger.ts` is correct for long/short options and futures (premium flow on
  open/close, futures P&L on close, margin block/release).
- **Margin** (`requiredMargin`) caps defined-risk structures at their max expiry loss — spreads get
  realistic margin, not naive per-leg. Good.
- **Server-authoritative pricing**: the client never sends a fill price; `priceLeg` prices every leg
  server-side. Tiered free/pro polling (`chainPollSeconds`) and freshness/degraded handling present.
- **Validation**: lots 1–50, ≤4 legs, strikes on the grid, max 20 open positions — enforced server-side.

---

## "Other bugs" beyond the F&O page (from this session)
- **Replay option chain** previously showed off data (NIFTY-only spot; synthetic premiums). **Fixed**
  on `lovable-sync` (Black-Scholes per the underlying bar, per-underlying spot) — pending the merge (#1).
- **Replay chart** bugs (₹1000 volume label, stretched single candle, duplicate Resume rows, lot 25
  vs 65). **Fixed** on `lovable-sync` — pending the merge (#1).
- **Range bars** chart type was missing vs the reference. **Added** on `lovable-sync` — pending merge (#1).

## Recommended order
1. **Merge `lovable-sync` → `main`** (#1) — makes every fix above live. Nothing else matters until this.
2. Fix #2 (spot marker clamp) and #3 (batch position quotes) — small, safe.
3. Decide the **data source** for a real adapter (unlocks OI/PCR/Max Pain + real replay).
4. Adopt the unified `<FnoPage>` IA (#6) and the build pack in `docs/fno-build/`.

## Summary
- F&O module is **well-architected and correct** — not a buggy page; it's a solid one.
- Only **minor** code issues: spot-marker edge case, per-position quote fan-out, expiry-STT
  simplification, bracket default inversion, dual navigation.
- The big blockers are **not bugs**: (a) **19 unmerged commits** keep all fixes off production, and
  (b) **no OI / real market-data feed** limits OI/PCR/Max Pain and real-day replay.
- Risky areas (double-fill, money math, margin, pricing authority) were checked and are **safe**.

# Strategy Engine Roadmap — Phased Plan

The roadmap touches 7 subsystems. To keep each turn shippable and verifiable, group work into 6 phases. Each phase is ~1–3 turns and lands a coherent slice.

## Phase A — Preset overhaul (foundation)
**Goal:** real, differentiated presets instead of 7 param tweaks.
- Expand the 7 presets into full `StrategyDefinition` profiles with distinct indicators, condition trees, and SL/TP logic
- Add **asset-class packs**: NSE Large-cap, NSE Small-cap, Crypto, US Stocks — each pack supplies its own commission, slippage, position size, sensitivity calibration
- Add **preset versioning**: `preset_id` + `version` stamped into saved strategies so an updated preset never silently mutates an old backtest

## Phase B — Engine power features
**Goal:** make the custom engine professional-grade.
- Wire all extended indicators (Supertrend, Ichimoku, StochRSI, OBV, ADX, Keltner) into `computeStrategyIndicators()` so they're selectable in the builder
- Add **NOT** node to the existing AND/OR tree (`{ kind: 'not', child }`)
- New operators: N-bar confirmed cross, histogram flip, simple price↔indicator divergence
- Dynamic SL/TP: trailing stop, chandelier exit, break-even-on-profit, time-based TP
- Position scaling: pyramid in, scale out in tranches (TP1/TP2)

## Phase C — Filters layer (between signal and fill)
**Goal:** common-sense gating that prevents bad trades.
- Volume filter (Nx 20-bar avg)
- Time-of-day filter (NSE 9:15–9:30 and 3:00–3:30 default-block)
- Spread/gap filter (body % of range, gap-up threshold)
- Volatility regime filter (ADX/BBW gate — trend strats need ADX>25, MR strats need ADX<20)
- Max open positions (global + per-strategy)
- *Skip event/holiday filter for now — needs a calendar feed*

## Phase D — Multi-timeframe + regime awareness
**Goal:** the single highest-impact accuracy upgrade.
- MTF: a condition can reference a different TF (e.g. "1H EMA up" while executing on 15m). Engine fetches a parallel OHLCV series and aligns bars by timestamp
- Market-regime detector (ADX + BBW) → 3 sub-modes per preset (Trending / Ranging / Volatile) auto-selected at runtime
- Session-aware param overrides for NSE (open / lunch / power hour)
- Adaptive parameters: ATR-scaled EMA periods (no user config)

## Phase E — Parameter system + optimizer
**Goal:** turn strategies into reusable, optimizable assets.
- Named params (`@rsi_period=14`) referenced throughout the tree
- Template gallery: Turtle breakout, 3-bar reversal, VWAP fade, ORB, gap-and-go — fully wired `StrategyDefinition` JSON
- Grid optimizer: param ranges → run all combos → Sharpe heatmap + over-fit cliff highlight
- Strategy versioning: auto-snapshot on every param change, diff view, rollback

## Phase F — Backtest quality + tearsheet completeness
**Goal:** make results trustworthy.
- Walk-forward validation (70/30 with rolling windows; OOS/IS Sharpe ratio warning)
- Monte Carlo trade-shuffle bands (5th/95th equity curves)
- Wire `tradingCharges.ts` fully into the backtest path; show "real cost vs flat commission" delta
- Benchmark vs NIFTY 50 buy-and-hold: alpha, beta, information ratio
- New tearsheet metrics: Sortino, CAGR, VaR/CVaR 95, Exposure %, Avg holding bars, R-multiple distribution, max consecutive losses, recovery factor, payoff ratio, beta/alpha vs NIFTY, Ulcer index, K-ratio

## Phase G (deferred) — AI layer + community
Best tackled after the engine stabilises:
- Post-backtest AI review (uses real metrics from Phase F)
- Auto-param suggestions (regime-aware defaults from Phase D)
- Per-trade "Why?" signal explanation cards
- Strategy marketplace + leaderboard (needs versioning from Phase E first)

NL→Strategy is already shipped.

## Recommended order
A → C → B → D → F → E → G

Rationale: presets and filters are low-risk, high-visibility, no new infra. Engine power features build on the tree we already have. MTF (D) needs new data plumbing — do it once the engine is stable. Optimizer (E) depends on the named-param refactor and is the biggest lift, so it goes near the end. AI layer (G) consumes everything below it.

## Technical notes
- Phase A versioning: add `preset_id text`, `preset_version int` columns to `strategy_definitions` migration
- Phase B NOT node: extend `LogicNode` union; engine eval just negates child result
- Phase C filters: new `StrategyDefinition.filters` block, evaluated after `evaluateSide` returns true and before order placement
- Phase D MTF: extend `IndicatorConfig` with optional `timeframe` field; engine pre-builds an indicators map per requested TF and looks up via bar timestamp
- Phase E params: store as `Record<string, number>` on the definition; condition `rightValue` becomes `number | { ref: string }`
- Phase F: Monte Carlo and walk-forward are pure functions over the existing trade list — minimal coupling

## What I need from you
Pick the next phase to ship. My recommendation is **Phase A** (preset overhaul + asset packs + versioning) — it's the most user-visible upgrade, fully self-contained, and unblocks the regime/session work in Phase D.

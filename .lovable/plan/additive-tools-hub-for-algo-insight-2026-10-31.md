# Additive Tools hub for Algo Insight

## Existing architecture audit
- React/Vite/Capacitor, HashRouter, shared glass UI and existing chart/backtest worker remain in place.
- `/backtest` and `/strategy-builder` currently both open `BacktestPage`; the separate `StrategyBuilderPage` exists but is not the current route target. Preserve the working rule editor, saved strategies, credits, results and exports rather than replace them.
- Stock/crypto backtests already use Yahoo/Binance candles and the existing strategy engine. F&O needs an underlying adapter; use underlying candles initially, explicitly labelled, without representing model prices as historical option quotes.
- Stock/crypto trading uses the authenticated `paper-trade` function and atomic server RPCs. F&O uses its isolated account ledger, shared model and version-checked commits. Replay stays completely separate.
- Closed trades have different source identities. F&O also has durable closed-trade records alongside bounded account history; verify their deployed schema before building the journal projection.
- No complete journal, custom stock/crypto leverage accounting, or shared breadth history was identified. These require additions, not just new settings fields.

## 1. Tools navigation and backtests
- Rename app navigation to **Tools**, change its icon and destination to `/tools`, and redirect `/backtest` to the hub. Keep existing strategy links compatible.
- Add five tool destinations: Custom Backtest, Preset Backtest, Trade Journal, Custom Margin, Advance/Decline.
- Each tool has a shared Stocks / F&O / Crypto selector, using existing responsive layouts, AppSelect and translations.
- Reuse the working backtest editor and worker. Add F&O underlyings from the admin catalogue, resolving Yahoo identifiers and contract configuration without changing replay.
- Custom Backtest retains editable rules/templates and saved strategies. Preset Backtest runs `STRATEGY_TEMPLATES` through the same engine with no rule editing.
- Both retain asset/timeframe/date-range selection, credit confirmation, metrics, equity/drawdown, trade log and CSV export. Paginate/search the real stock and crypto catalogues rather than call a small sample list “all assets.”

## 2. Trade Journal
- Automatically project authoritative closed stock, crypto and F&O practice trades into a durable owner-scoped review feed; use source-qualified stable IDs and idempotent capture so retries and partial closes cannot duplicate entries.
- Add per-trade and `day:YYYY-MM-DD` journal entries, a review inbox, setup labels, reusable tags capped at **20 per user**, quick notes capped at **200** characters and reflections capped at **1000**.
- Store screenshots privately with owner-only access and expiring display links; use the existing native file/export conventions where applicable.
- Display recorded entry/exit, quantity, realized P&L and holding time. R-multiple is available only when actual initial risk was recorded; never invent it for old trades.
- Add win rate, average recorded R, expectancy, profit factor, equity curve, calendar P&L and breakdowns by tag/setup/symbol/market. Undefined ratios display unavailable rather than zero or infinity.
- Add user-triggered **Pro + credits** AI Insight reviewing notes and recorded timing/sizing/frequency, using the existing Gemini 3.1 Flash Lite policy. Observations only, no advice or invented psychology; preserve the non-advisory label and existing credit popups.
- Reuse shared gamification, with deduplicated journal actions rather than awarding XP on every page visit.

## 3. Custom Margin
- Add flag-gated, user-owned server settings, Pro eligibility checks, reset and admin audit.
- Stocks: leverage **1x–10x**, funding rate and pledge/unpledge charges. F&O: margin percentage overriding the global default. Crypto: bounded max leverage.
- Keep defaults equal to today's accounting behavior; bounds for unspecified rates/charges and crypto leverage are centrally admin-configured with conservative defaults.
- Integrate effective settings into actual server order and reservation calculations, including market/limit/bracket entry, partial/full close and automated fills. Snapshot effective settings on each new position/order so later edits never rewrite existing liabilities.
- Stock/crypto leverage needs explicit borrowed-notional, collateral, interest/fees and close reconciliation additions to existing accounting. Do not ship cosmetic leverage controls that leave cash checks unchanged.
- Apply entitlement, feature flag and numeric clamps on the server; reject nonfinite/invalid input. Downgrade/reset affects new orders only. Preserve server-set prices, nonnegative available cash and duplicate-fill protections.

## 4. Advance/Decline
- Compute from the app's NSE stock master, active F&O underlyings and tracked crypto pairs using existing Yahoo batch/Binance paths; no scraping or new paid service.
- Collect quotes once per shared refresh bucket, using leases and cache reuse across users. Never fetch the entire universe separately from each phone.
- Show advancers, decliners, unchanged, A/D ratio, percentages and a small cumulative A/D chart. Define the line as accumulated per-bucket net breadth, reset by the market session/day; deduplicate buckets.
- Expose successful/expected coverage, missing quotes and source timestamp range. Missing/stale prices are excluded, not counted as unchanged; zero decliners gives an unavailable ratio.
- Keep stock/F&O refresh market-hours-aware and crypto on its existing cadence. No invented option OI or exchange-wide coverage claims.

## Technical changes
### Existing integration files
- `src/App.tsx`, `src/components/DesktopSidebar.tsx`, `src/components/MobileBottomNav.tsx`, `src/i18n/translations.ts`.
- `src/pages/BacktestPage.tsx`, relevant existing strategy/worker interfaces, asset catalogue and F&O configuration hooks. Preserve `StrategyBuilderPage` compatibility rather than silently replace its behavior.
- `supabase/functions/paper-trade/index.ts`, narrow server accounting RPCs and relevant equity/crypto order workers.
- `supabase/functions/fno-paper/index.ts`, shared options ledger/orders/worker/settlement only where live-practice margin settings need resolving; no replay-engine edits.

### Additive modules and database objects
- Focused `src/pages/tools/` pages and shared `src/lib/tools/` market/backtest/journal/breadth helpers; React Query keys scoped by signed-in user for private data.
- Owned `trade_journals`, journal tags and durable closed-trade projection records; key uniqueness includes owner and source. Fields include journal key/type, parent trade identifier, note/reflection, setup and nullable pattern identifiers.
- Owned custom-margin settings and append-only audit records; position/order accounting snapshots added only where missing.
- Shared breadth latest/history/lease objects, service-only writes and authenticated aggregate reads.
- All schema changes use the migration tool, explicit grants and RLS. Public privileged functions are service-only; user RPCs check ownership and entitlements internally.
- Private journal screenshot bucket through Storage API with owner policies; no profile table or unrelated service added.
- Authenticated journal-review and breadth APIs follow the existing function-invocation conventions, input validation and rate limiting. Exact existing RPC/schema signatures are verified before implementation.

## Validation and completion
- Tests for three-market asset routing and preset execution, journal identity/partial-close dedupe, 20/200/1000 limits, ownership, absent risk metrics, credit/Pro gates, margin clamps and lifecycle reconciliation, cache concurrency, breadth coverage and cumulative bucket dedupe.
- Run existing chart/replay/F&O/order and backtest regressions. Check signed-in Tools navigation, old-path redirect, all market selectors, a real backtest, journal save/readback, screenshot access, margin save/reset/server application and breadth freshness on desktop/phone in both themes.
- Deploy changed functions and verify their actual responses. Market-hours-dependent fills and installed-device notifications remain explicitly unverified until their real conditions are available; never bypass pricing/session safeguards to claim success.
- Keep `roadmap.md` current and document setup, flags, bounds, request cadence and measured limitations. No new external credentials are expected beyond the existing services.

## Boundaries
- No F&O/replay rebuild, real trading, third-party scraper or invented historical option feed.
- No fabricated risk figures for old trades. Existing data gaps remain visible.
- Full stock/crypto margin support ships only after server accounting reconciliation passes, not merely because settings can be saved.
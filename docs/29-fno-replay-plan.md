# F&O replay: audit and implementation plan

## Audit
- React/Vite and Capacitor share the existing HashRouter, protected routes and mobile bottom navigation. Keep all existing destinations and add F&O before Portfolio, retaining Portfolio as the last tab.
- Existing lightweight-charts, chart overlays, drawing hooks and indicator renderer can be reused. TradingChart itself fetches live Yahoo prices and changes the ordinary trading store; compose a historical-only chart with its existing tools instead of introducing live data into replay.
- Existing paper-trade executes against current Yahoo/Binance prices and ordinary account cash. Historical replay requires an isolated session execution adapter, not writes to ordinary holdings or account balance.
- Reuse authenticated Cloud requests, subscription records, expiry validation and server-only mutations. No new auth, payment system or global wallet.
- No contract-level Indian futures/options history or authorized redistribution source exists in the inspected integrations. Yahoo spot and Binance crypto are not substitutes. The new module will use prominently labelled synthetic datasets until validated, permitted data is ingested.
- No new ZeroStake screenshots accompanied this upload; interaction design follows the written brief and existing Algo Insight design system.

## Implementation
1. Add F&O landing, futures and options protected workspaces in the existing app shell, using current tokens, safe areas and controls.
2. Create a provider-independent dataset contract and deterministic replay engine shared with the server. Fetch a dataset once; chart, chain, indicators and orders consume its historical clock without provider polling.
3. Persist owned sessions/checkpoints and bounded action history separately from the ordinary portfolio. The server derives fills from its validated dataset; compare-and-swap commits and action IDs prevent duplicate/concurrent money changes.
4. Gate speed using existing active Pro/Elite subscriptions: Free/Basic up to 1x, Pro/Elite up to 12x. Revalidate on meaningful actions, not each candle.
5. Reuse chart overlay/drawings/indicator renderer; provide date, contract, expiry/strike/call-put, timeframe, playback/seek, lot quantity, open positions and closed-trade statistics.
6. Verify deterministic calculations/security and signed-in futures/options end-to-end on desktop/mobile. Document exact remaining production-data requirements.

## Execution convention
At a completed source bar, an order fills at that known bar's close (not the future close of an incomplete aggregated candle). Both entry and exit use explicitly configured practice fees, rounded to INR paise. Reserve full contract notional as conservative virtual collateral for either direction; this is not exchange margin or exact execution. Rewind reconstructs from bounded action history and truncates the abandoned future branch before a new trade. No ordinary account cash or holdings are changed.

## Verification and remaining limits
- 22 targeted tests pass for clock, speeds, lot accounting, negative P&L, fees, missing data, rewind and related plan/trading rules.
- Signed-in browser: Futures buy/close and Options sell/close read back completed trades; play/pause and saved-session restoration work. Desktop and 390px mobile layouts inspected; no horizontal overflow or browser errors in the final run.
- Database readback confirms profiles use auth identity, owner-only session SELECT policy, no anonymous reads or authenticated writes, and service-only checkpoint execution. Initial inherited table grants were explicitly revoked in the follow-up migration.
- Production historical data remains blocked on an authorized contract-level source or permitted uploaded dataset. Current fixtures are labelled synthetic and contract specifications are illustrative. No production-history claim, paid provider purchase, native-device validation or publishing was performed.
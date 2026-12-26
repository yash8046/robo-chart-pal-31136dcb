# API reference

Every backend endpoint is a Supabase Edge Function in [`supabase/functions/`](../supabase/functions). This file lists all 88 of them. Database functions that the app calls directly are in [DATABASE.md](DATABASE.md#functions-the-app-calls-directly).

## Rules for all endpoints

- **Address:** `<VITE_SUPABASE_URL>/functions/v1/<name>`. The app calls `supabase.functions.invoke(name)`; `src/lib/fetchInterceptor.ts` may send the call through the Cloudflare proxy `api.algoinsight.in/fn/<name>`.
- **Method:** `POST` with a JSON body unless stated. Every function answers `OPTIONS` for CORS.
- **Headers:** `apikey` (public key) and `Authorization: Bearer <user session>`. The app sends `x-app-platform`, `x-app-version` and `x-app-build` to `version-check` only. Functions with the version gate answer `426` when these headers are present and the build is below `app_releases.minimum_supported_build`.
- **Sign-in is checked in code,** with `authenticateRequest` (user), `authenticateOptional` (guest allowed), `serveAdmin` (staff), `serveCustomer` (website payments) or `rejectUntrustedJobCaller` (scheduler). `verify_jwt` in `supabase/config.toml` is only a first filter: webhooks, public endpoints and scheduler jobs run with it off, and some functions missing from the file are deployed with it off. Two functions depend on it being **on**, because they trust the role inside the token: `send-transactional-email` and `process-email-queue` (guarded by `src/test/emailFunctionGateway.test.ts`).
- **Suspended accounts** get `403 { code: "account_banned" }`.
- **Errors** are `{ error, code? }`. Market data outages are normally `200 { status: "unavailable" }`, so a missing price is never shown as data.
- **"Used by"** lists files below `src/`. A dash means the scheduler, a webhook or an outside service calls it.

## Contents

- [Practice trading](#practice-trading) (5)
- [F&O practice trading](#fo-practice-trading) (7)
- [F&O market data and replay](#fo-market-data-and-replay) (5)
- [Market data](#market-data) (13)
- [AI](#ai) (9)
- [Payments](#payments) (18)
- [Account and email](#account-and-email) (14)
- [Notifications](#notifications) (7)
- [Admin](#admin) (5)
- [Website and sharing](#website-and-sharing) (4)

## Practice trading

Money moves only through these functions. The app says **what** to trade; the server sets the price. A price in the request is rejected or ignored.

### `paper-trade`

The only path that moves practice cash, holdings and trade history for stocks, crypto and SIP sales. Fetches the price (Yahoo, Binance), computes charges and calls the `pt_*` database functions with an account lock.

- **Method:** POST
- **Access:** Signed in, not suspended, onboarding completed
- **Request:** `action` plus its fields:
  - `stock_market`: `side`, `symbol`, `yahoo_symbol?`, `quantity`, `position_id?`, `trade_id?`, `product?` (`intraday`/`delivery`)
  - `stock_close`: `position_id`, `trade_id?`
  - `stock_bracket`: `symbol`, `yahoo_symbol?`, `stock_name?`, `quantity`, `stop_loss_price`, `target_price`
  - `stock_fill_order`: `order_id`
  - `crypto_market`: `side`, `pair`, `quantity`, `display_currency?`, `position_id?`, `trade_id?`
  - `crypto_close`: `position_id`, `trade_id?`
  - `crypto_place_order`: `pair`, `side`, `category`, `limit_price_usd`, `quantity`, `ttl_ms?`, `stop_loss_price_usd?`, `target_price_usd?`
  - `crypto_fill_order`: `order_id`
  - `sip_sell`: `holding_id`, `quantity`
- **Response:** The database result: executed price, charges, updated balance and position, or the created order. `trade_id` makes a repeat a no-op.
- **Errors:** `400 invalid_request` · `401` · `403 onboarding_required` / suspended · `409` rejected by the ledger (for example not enough cash) · `423 trading_paused` (`paper_trading_kill`) · `503` price or crypto unavailable
- **Used by:** `lib/paperTradeApi.ts`

### `execute-limit-orders`

Fills, expires and triggers waiting stock, bracket and queued SIP sale orders. Checks the end of an order before price and market hours, so an order on a delisted symbol still ends.

- **Method:** POST
- **Access:** Scheduler, every 5 minutes. `?force=1` needs the service role
- **Request:** None
- **Response:** Run counters; details go to `order_execution_runs` and `order_execution_events`.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

### `refresh-paper-position-prices`

Stores the latest price on every open position so reports are current. Always writes account rupees.

- **Method:** POST
- **Access:** Scheduler, daily
- **Request:** None
- **Response:** Counts of updated and skipped positions.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

### `sip-cron`

Runs due SIP plans: market hours and holidays, price, allocation through `execute_sip_allocation`, then push and email. Without a fresh price nothing is bought and the plan is tried again an hour later. One run handles six plans; the rest stays due for the next run, because Supabase limits how often one run may call other functions.

- **Method:** POST
- **Access:** Scheduler for all due plans; a signed-in user only for a plan they own
- **Request:** `planId?`
- **Response:** `{ processed, … }` for a run, `{ planId, result, … }` for one plan.
- **Errors:** `401` · `403` not the owner / suspended · `404` plan not found · `500`
- **Used by:** `hooks/useSipData.ts`

### `migrate-local-data`

Moves on-device practice data to the cloud account after an upgrade. One transaction, safe to repeat with the same key.

- **Method:** POST
- **Access:** Signed in, not suspended
- **Request:** `migration_key` (uuid), `balance`, `positions[]`, `trades[]`, `watchlist[]`
- **Response:** The result of `migrate_local_trading_data()`.
- **Errors:** `400 invalid_json` / `invalid_migration_key` · `401` · `413 payload_too_large` · `500`
- **Used by:** `lib/localDb/upgradeSync.ts`


## F&O practice trading

Fills use the exchange price of the contract, the same one that the chain and the chart show (`withExchangePrices` in `_shared/options/exchangeQuote.ts`). A contract without a price takes no order. `version` is the account version the app last saw; a stale one returns `409 conflict`.

### `fno-paper`

F&O practice account: quotes, positions, orders, brackets, after-market orders. Account, orders and trades commit together in `fno_commit_order_account`. The cash in the answer is the cash shared with stocks and crypto, without what their waiting orders reserve. A reset takes back what F&O earned or lost and leaves other cash alone; it answers 400 when an F&O profit is already in use elsewhere.

- **Method:** POST
- **Access:** Signed in, not suspended, onboarding completed. 90 requests a minute
- **Request:** `action` plus its fields:
  - `account`, `fill_orders`
  - `quote`: `symbol`
  - `open`: `version`, `symbol`, `expiry`, `legs[1-4]`, `strategyName?`
  - `close`: `version`, `positionId`, `lots?` (part of a position with one leg)
  - `match_pairs`: `version`; closes contracts that an older version left open on both sides
  - `place_limit`: `version`, `symbol`, `expiry`, `leg`, `limitPrice`, `timeInForce` (`DAY`/`IOC`), `amo?`
  - `place_bracket`: `version`, `symbol`, `expiry`, `leg`, `stopLoss`, `target`
  - `modify_sl_tp`: `version`, `groupId`, `stopLoss`, `target`
  - `modify_amo`: `version`, `orderId`, `limitPrice`
  - `cancel_order`: `version`, `orderId`
  - `reset`: `version`
  
  A leg is `{ kind: option|future, optionType?: CE|PE, strike?, side, lots }`.
- **Matching:** An order first closes lots of the same contract on the other side, oldest first; only the rest opens a position and needs margin. The same rule holds for limit, bracket, GTT and after-market fills.
- **Response:** The account with positions and orders, after `open` also `execution: { closedLots, openedLots, realized, price }`. A missing market price is `200 { status: "unavailable", message, retryAfterSeconds }`, never an invented fill.
- **Errors:** `400` invalid · `401` · `403` setup not finished · `409` version conflict or rule broken · `423` paused · `429` · `500`
- **Used by:** `lib/fno/api.ts`, `lib/fno/basket.ts`

### `gtt`

Good-till-triggered orders: create, list, change, cancel. The app never sets the status.

- **Method:** POST
- **Access:** Signed in, not suspended. 60 requests a minute
- **Request:** `create`: `leg`, `oco?`, `expiresAt?` · `modify`: `gttId`, `patch` · `cancel`: `gttId` or `groupId` · `list`
- **Response:** `{ gtts }`, `{ ok: true }` or `{ group_id, gtt_ids }`.
- **Errors:** `400` · `401` · `403 gtt_disabled` · `409 gtt_not_active` · `423 trading_paused` · `429`
- **Used by:** `components/fno/FnoOrders.tsx`, `components/fno/FnoTradeSheet.tsx`, `lib/fno/api.ts`, `pages/FnoMarketPage.tsx`

### `fno-check-orders`

Fills waiting F&O limit and bracket orders while the app is closed and sends the tracked pushes.

- **Method:** POST
- **Access:** Scheduler, each minute in market hours while orders are open; until the exchange closes: 15:45 IST for NSE and BSE, 23:30 or 23:55 for commodities (own project)
- **Request:** None; user, symbol, clock and price are never accepted
- **Response:** Counts of checked, filled and rejected orders.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

### `gtt-eval`

Checks active GTTs and places the triggered order. The status change is atomic, so an overlapping run cannot trigger twice.

- **Method:** POST
- **Access:** Scheduler, each minute in market hours while GTTs are active
- **Request:** None
- **Response:** Counts of checked, triggered, expired and rejected GTTs.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

### `amo-release`

Releases parked after-market orders at the next session open, or rejects them with a reason.

- **Method:** POST
- **Access:** Scheduler, 09:12 and 09:20 IST
- **Request:** None
- **Response:** Counts of released, rejected and rolled orders.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

### `fno-settle-expiries`

Settles expired F&O positions at the official close of the last trading day and releases locked funds.

- **Method:** POST
- **Access:** Scheduler, after the close and once in the morning as catch-up
- **Request:** None
- **Response:** Counts of settled accounts and positions.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

### `fno-span-margin`

SPAN and exposure margin for a basket, for display on the order ticket.

- **Method:** POST
- **Access:** Public
- **Request:** `legs[]`
- **Response:** `{ total, per_leg, stale, as_of, source }`
- **Errors:** `400 bad_request` · `405`
- **Used by:** `lib/fno/spanMargin.ts`


## F&O market data and replay

`fno-live`, `fno-stream`, `fno-replay`, `fno-span-margin` and `market-data` can be deployed to a second Supabase project (`VITE_FNO_SUPABASE_URL`). A session from the main project cannot be verified there, so the caller counts as a guest and is limited by IP.

### `fno-live`

Option chain, futures, expiries and quotes from the configured provider, with a bounded cache. Provider outages are typed, never faked. After the close the price is the last trade, not the closing average that the source sends.

- **Method:** POST
- **Access:** Guest or signed in. 120 requests a minute
- **Request:** `operation` (`status`, `underlyings`, `quote`, `expiries`, `prices`, snapshot, `replay`), `symbol`, `kind`, `expiry?`, `offset`, `limit`. `prices` takes `underlying` and `contracts[1-40]` (`{ kind: option|future, strike?, optionType?, expiry }`) and answers `{ prices: { "<contract>": { ltp, previousClose, changePercent } } }`; a contract without a price is absent
- **Response:** `{ status, snapshot, expiries, freshness, pagination }` or `{ status: "unavailable", code, retryAfterSeconds }`.
- **Errors:** `400` · `405` · `500`; rate limits come back as `200 unavailable` with a wait time
- **Used by:** `components/replay/LiveFnoQuotes.tsx`, `integrations/supabase/fnoClient.ts`, `lib/fno/liveClient.ts`

### `fno-stream`

WebSocket push of F&O snapshots for Pro and Elite.

- **Method:** GET (WebSocket)
- **Access:** Guest or signed in. 30 openings a minute
- **Request:** WebSocket upgrade, then subscribe messages
- **Response:** Snapshot messages at the plan cadence.
- **Errors:** `426` upgrade required · `429`
- **Used by:** `lib/fno/liveClient.ts`

### `fno-replay`

Historical replay: catalogue, one day of real candles, and server-side sessions of older app versions.

- **Method:** POST
- **Access:** Catalogue and dataset for guests; sessions need an onboarded account
- **Request:** `catalog`: `symbol?` · `dataset`: `datasetId` · `start`: `datasetId`, `contractId`, `cursor` · `resume`/`delete`: `sessionId` · `checkpoint`: `sessionId`, `version`, `cursor`, `actions[]`
- **Response:** `{ session, capabilities, … }` with candles and contract terms; `{ status: "conflict", session }` when another device was faster.
- **Errors:** `400` · `401` · `403` · `404` · `409` · `429` · `503`
- **Used by:** `integrations/supabase/fnoClient.ts`, `lib/replay/repository.ts`, `pages/tools/ToolsPage.tsx`

### `fno-replay-ingest`

Stores the finished day of index candles so it stays replayable.

- **Method:** POST
- **Access:** Scheduler, 16:05 IST on weekdays
- **Request:** None
- **Response:** Stored and skipped days.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

### `user-cadence-policy`

Refresh speed for the caller: 5 s for guests, Free and Basic; 0.4 s and streaming for Pro and Elite.

- **Method:** GET or POST
- **Access:** Guest or signed in
- **Request:** None
- **Response:** Intervals in ms, streaming flag and WebSocket address. Falls back to the free policy on an error.
- **Errors:** `405`
- **Used by:** `lib/useCadencePolicy.ts`


## Market data

### `market-data`

Indian stock quotes, indices, candles, depth, company details, search and contract lookup.

- **Method:** POST
- **Access:** Guest or signed in. 300 requests a minute
- **Request:** `action`: `quote`, `quotes` (up to 50 symbols), `indices`, `chart`, `depth`, `depth-fno`, `company`, `search`, `resolve-contract`, `chart-auth-probe`, `chart-auth-diagnose`
- **Response:** `{ status: "available", … }`
- **Errors:** `400` invalid · `404 not_found` · `429` · `502 unavailable`
- **Used by:** `lib/stocks/marketClient.ts`, `lib/stocks/stocksApi.ts`, `pages/Index.tsx`, `hooks/useFnoSearch.ts`
- **`search`:** listed futures and options carry their contract code in `upstreamContractId`, or `expiry`, `strike` and `optionType` when a fallback answered. Asked in order until one finds something: Groww `global/st_query`, Groww `global_v2/st_query_global_v3`, Upstox `search/open/v1`

### `yahoo-finance`

Candles and latest price for stocks and indices.

- **Method:** POST
- **Access:** Public
- **Request:** `symbol`, `region?`, `range?`, `interval?`, `skipCache?`, `symbolIsYahoo?`
- **Response:** Candles, last price, previous close, currency and exchange.
- **Errors:** `400 symbol is required` · `500` temporarily unavailable
- **Used by:** `lib/priceSource.ts`, `lib/yahooFinance.ts`, `stores/tradingStore.ts`; functions `backfill-stock-fundamentals`, `sip-cron`

### `yahoo-finance-fundamentals`

Company fundamentals, served from the `stock_fundamentals` cache when fresh.

- **Method:** POST
- **Access:** Public
- **Request:** `symbol`
- **Response:** Valuation, growth, margins, balance sheet and profile fields.
- **Errors:** `400` · `500`
- **Used by:** `pages/StockDetailPage.tsx`; functions `backfill-stock-fundamentals`

### `market-movers`

Top gainers and losers for a market.

- **Method:** POST
- **Access:** Public
- **Request:** `market`, `count`
- **Response:** `{ gainers, losers, fallback, price_lookup }`
- **Errors:** `500`
- **Used by:** `components/ExploreStocks.tsx`, `lib/marketPrefetch.ts`, `pages/StockListPage.tsx`; functions `notify-market-sessions`

### `tools-breadth`

Advance/decline counts from timestamped prices, computed by one caller at a time.

- **Method:** POST
- **Access:** Signed in, not suspended. 30 a minute
- **Request:** `market`
- **Response:** `{ status, snapshot, history, marketClosed, refreshSeconds }`
- **Errors:** `400` · `401` · `405` · `429`
- **Used by:** `pages/tools/BreadthPage.tsx`

### `tools-dii-fii`

FII and DII money flow, cash and F&O.

- **Method:** POST
- **Access:** Signed in, not suspended. 30 a minute
- **Request:** `segment`
- **Response:** `{ status, rows, sourceAt, cached }`; outage: `status: "unavailable"` with the last rows.
- **Errors:** `400` · `401` · `405` · `429`
- **Used by:** `pages/tools/DiiFiiPage.tsx`

### `tools-heatmap`

Index and sector heat map (NSE, BSE).

- **Method:** POST
- **Access:** Signed in, not suspended. 30 a minute
- **Request:** `exchange`
- **Response:** `{ status, groups, sourceAt, cached }`
- **Errors:** `400` · `401` · `405` · `429`
- **Used by:** `pages/tools/HeatmapPage.tsx`

### `tools-fno-search`

Finds F&O instruments: own contract table first, public search second.

- **Method:** POST
- **Access:** Signed in, not suspended. 60 a minute
- **Request:** `query`
- **Response:** `{ status, hits, localCount, usedUpstream }`
- **Errors:** `400` · `401` · `405` · `429`
- **Used by:** older app versions only. The app now asks `market-data` with `search`, which names single contracts

### `tools-symbol-logo`

Logo proxy with an allow-list of paths.

- **Method:** GET
- **Access:** Public
- **Request:** `?path=`
- **Response:** Image bytes, cached.
- **Errors:** `400` · `405` · `502`
- **Used by:** `lib/symbolLogo.ts`, for indices, commodities and F&O shares without a file in our own store (`InstrumentLogo`, `ContractLogo`, `StockLogo`). The names are a fixed, checked list; `npx tsx scripts/symbol-logos.ts` renews the part for shares. Never guess a name

### `seed-logo`

Finds, enlarges and stores a missing logo in the `stock-logos` bucket.

- **Method:** POST
- **Access:** Signed in, not suspended, rate limited
- **Request:** `symbol`, `name?`, `domain?`, `assetType?`, `sourceUrls?`
- **Response:** `{ success, url, … }`
- **Errors:** `400` · `429` · `500`
- **Used by:** `lib/logoStore.ts`

### `fetch-stock-logos`

Fills missing stock logos in batches.

- **Method:** POST
- **Access:** Scheduler, daily
- **Request:** `batchSize?`, `symbols?`, `retries?`
- **Response:** Counts.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

### `backfill-stock-fundamentals`

Refreshes old fundamentals.

- **Method:** POST
- **Access:** Scheduler, weekly
- **Request:** `?limit=`, `?stale_days=`
- **Response:** Counts.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

### `validate-stock-fundamentals`

Checks stored fundamentals for missing or impossible values.

- **Method:** POST
- **Access:** Scheduler, weekly
- **Request:** `batchSize?`, `symbols?`, `includeOptional?`
- **Response:** Report rows in `fundamentals_validation_log`.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —


## AI

All calls use the fixed model policy (`_shared/ai/modelPolicy.ts`). Credits are checked first and charged only after a usable answer, with an idempotency key. Output is observational; it never recommends a trade.

### `ai-analysis`

Full AI analysis of a stock or coin. **2 credits.**

- **Method:** POST
- **Access:** Signed in, not suspended, rate limited
- **Request:** `pair`, `timeframe`, `indicators`, `ruleSignal`, `lang?`, `displayCurrencyLabel?`, `displayCurrencySymbol?`
- **Response:** Analysis fields plus `credits_consumed`, `credits_remaining`, `request_id`.
- **Errors:** `400` invalid body · `401`/`403` not signed in / suspended · `402 INSUFFICIENT_CREDITS` · `429` rate limit or `DAILY_AI_LIMIT_REACHED` · `423 AI_PAUSED` switched off by an admin flag · `503` not configured · `502`/`504` provider failed or timed out (no credits used)
- **Used by:** `components/CryptoTradeBottomSheet.tsx`, `components/TradeBottomSheet.tsx`, `hooks/useAIAnalysis.ts`, `hooks/useStockAIAnalysis.ts`, `lib/aiGate.ts`

### `ai-explanation`

Text for factor scores the app already computed. Free, 10 a minute and 60 an hour.

- **Method:** POST
- **Access:** Signed in, not suspended
- **Request:** `symbol`, `assetType`, `timeframe`, `bias`, `confidence`, `factorScores`, `indicators`, …
- **Response:** `{ summary, keyDrivers[], riskFactors[], commentary }`; a provider error adds a `fallback` text.
- **Errors:** `400` · `401` · `423 AI_PAUSED` · `429` · `500`
- **Used by:** `hooks/useAIAnalysis.ts`, `hooks/useStockAIAnalysis.ts`, `lib/analysis/keyFactors.ts`

### `explain-chart`

Explains the visible chart. **1 credit.**

- **Method:** POST
- **Access:** Signed in, not suspended, flag `explain_chart_enabled`
- **Request:** `symbol`, `timeframe`, `indicators`, `mode`, `dateContext?`
- **Response:** `{ explanation, aiTier, credits_remaining, credits_consumed, request_id }`
- **Errors:** `400` invalid body · `401`/`403` not signed in / suspended · `402 INSUFFICIENT_CREDITS` · `429` rate limit or `DAILY_AI_LIMIT_REACHED` · `423 AI_PAUSED` switched off by an admin flag · `503` not configured · `502`/`504` provider failed or timed out (no credits used)
- **Used by:** `components/ExplainChartButton.tsx`

### `explain-trade`

Explains one backtest trade. **1 credit.**

- **Method:** POST
- **Access:** Signed in, not suspended
- **Request:** `symbol`, `timeframe`, `strategy`, `trade`, `mode`
- **Response:** Same as `explain-chart`.
- **Errors:** `400` invalid body · `401`/`403` not signed in / suspended · `402 INSUFFICIENT_CREDITS` · `429` rate limit or `DAILY_AI_LIMIT_REACHED` · `423 AI_PAUSED` switched off by an admin flag · `503` not configured · `502`/`504` provider failed or timed out (no credits used)
- **Used by:** `components/ExplainTradeButton.tsx`

### `compare-charts`

Compares two assets. **2 credits.** No caller in the current app; kept for installed older versions.

- **Method:** POST
- **Access:** Signed in, not suspended
- **Request:** `a`, `b`, `timeframe`
- **Response:** Same as `explain-chart`.
- **Errors:** `400` invalid body · `401`/`403` not signed in / suspended · `402 INSUFFICIENT_CREDITS` · `429` rate limit or `DAILY_AI_LIMIT_REACHED` · `423 AI_PAUSED` switched off by an admin flag · `503` not configured · `502`/`504` provider failed or timed out (no credits used)
- **Used by:** —

### `nl-to-strategy`

Turns a sentence into a backtest strategy. **2 credits.** No screen calls it at the moment.

- **Method:** POST
- **Access:** Signed in, not suspended
- **Request:** `prompt` (8-800 characters), `market`
- **Response:** `{ strategy, credits_remaining, credits_consumed, request_id }`
- **Errors:** `400` invalid body · `401`/`403` not signed in / suspended · `402 INSUFFICIENT_CREDITS` · `429` rate limit or `DAILY_AI_LIMIT_REACHED` · `423 AI_PAUSED` switched off by an admin flag · `503` not configured · `502`/`504` provider failed or timed out (no credits used)
- **Used by:** —

### `fno-ai-insight`

Reads an option chain or strategy, or drafts legs from a view. **2 credits.** All numbers are computed on the server.

- **Method:** POST
- **Access:** Signed in, not suspended, flag for F&O AI
- **Request:** `mode`, `symbol`, `expiry`, `legs?`, `view?`
- **Response:** `{ mode, result, facts, credits_remaining, credits_consumed, disclaimer }`
- **Errors:** `400` invalid body · `401`/`403` not signed in / suspended · `402 INSUFFICIENT_CREDITS` · `429` rate limit or `DAILY_AI_LIMIT_REACHED` · `423 AI_PAUSED` switched off by an admin flag · `503` not configured · `502`/`504` provider failed or timed out (no credits used) · `403 fno_ai_disabled`
- **Used by:** `components/fno/FnoAiInsight.tsx`, `components/fno/terminal/FnoChartAiInsight.tsx`

### `journal-review`

AI review of one journal entry against the owner's real trades. **2 credits.**

- **Method:** POST
- **Access:** Signed in, not suspended, Pro or Elite
- **Request:** `journal_key`
- **Response:** `{ review, disclaimer }`
- **Errors:** `400` · `401` · `402` · `403` Pro plan required · `404` no saved entry · `429` · `502`/`503` no credits used
- **Used by:** `pages/tools/JournalPage.tsx`

### `algo-bot`

AlgoBot chat. Chat **1 credit**, analysis **2 credits**, report **3 credits**.

- **Method:** POST
- **Access:** Signed in, not suspended, flag `algo_bot_enabled`
- **Request:** `message` (up to 4,000 characters), `mode`, `history?`, `portfolioSummary?`, `userSummary?`
- **Response:** `text/event-stream`; headers `X-Credits-Cost`, `X-Credits-Remaining`, `X-Request-Id`.
- **Errors:** `400` invalid body · `401`/`403` not signed in / suspended · `402 INSUFFICIENT_CREDITS` · `429` rate limit or `DAILY_AI_LIMIT_REACHED` · `423 AI_PAUSED` switched off by an admin flag · `503` not configured · `502`/`504` provider failed or timed out (no credits used)
- **Used by:** `hooks/useAlgoBot.ts`


## Payments

See [PAYMENT_DOCUMENTATION.md](PAYMENT_DOCUMENTATION.md) for the flows. A client answer is never proof of payment; every grant follows a check with the store or gateway.

### `verify-payment`

Google Play: verifies a purchase token with Google and grants once.

- **Method:** POST
- **Access:** Signed in, not suspended
- **Request:** `productId`, `purchaseToken`, `productType` (`subs`/`inapp`), `orderId?`
- **Response:** `{ success, credits_added, status, … }`. Product, quantity, order and time come from Google.
- **Errors:** `400` invalid or rejected by Google (final) · `401` · `405` · `202` not confirmed yet, `retryable: true`
- **Used by:** `lib/billingService.ts`

### `finalize-google-play-purchase`

Records that the app consumed or acknowledged a purchase.

- **Method:** POST
- **Access:** Signed in, not suspended, owner of the purchase
- **Request:** `purchaseToken`, `consumed?`, `acknowledged?`
- **Response:** `{ success, … }`
- **Errors:** `400` · `401` · `404 not_found` · `405` · `500` retry
- **Used by:** `lib/billingService.ts`

### `payment-webhook`

Google Play Real-time developer notifications: lifecycle, refunds, lost purchases.

- **Method:** POST
- **Access:** Google-signed Pub/Sub token (audience and service account checked) or the shared header token
- **Request:** Pub/Sub envelope `{ message: { data } }`
- **Response:** `200` handled or ignored
- **Errors:** `401` bad signature · `405` · `500`/`503` Pub/Sub sends it again
- **Used by:** —

### `reconcile-play-subscriptions`

Re-reads Google's state for subscriptions near or past their end, and sweeps refunds.

- **Method:** POST
- **Access:** Scheduler, hourly
- **Request:** None
- **Response:** Counts and errors.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

### `retry-pending-purchases`

Finishes purchases Google could not confirm before; closes those it will never confirm.

- **Method:** POST
- **Access:** Scheduler every 15 minutes, or `x-retry-secret`
- **Request:** None
- **Response:** Counts.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

### `verify-apple-purchase`

App Store: reads the transaction from Apple and grants once.

- **Method:** POST
- **Access:** Signed in, not suspended
- **Request:** `transactionId`
- **Response:** `{ success, status, credits_added, expiryDate, … }`. Errors that may pass are `200` with `retryable: true`.
- **Errors:** `400` invalid · `401` · `403 account_banned` · `405`
- **Used by:** `lib/appleBillingService.ts`

### `apple-notifications`

App Store Server Notifications V2. The entitlement is always read from Apple again.

- **Method:** POST
- **Access:** Apple JWS signature, certificate chain and bundle id
- **Request:** `signedPayload`
- **Response:** `200` handled or ignored
- **Errors:** `400` · `401` invalid signature · `405` · `500` Apple sends it again
- **Used by:** —

### `reconcile-apple-subscriptions`

Reads tracked App Store subscriptions again and credits missed renewals.

- **Method:** POST
- **Access:** Scheduler, hourly (scheduled by migration `20261223100000`)
- **Request:** None
- **Response:** Counts.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

### `razorpay-create-order`

Website: starts a credit pack purchase at the server's price.

- **Method:** POST
- **Access:** Signed in, not suspended
- **Request:** `productId` (`credits_25`, `credits_60`, `credits_150`)
- **Response:** `{ orderId, amount, currency, keyId, productId, label }`
- **Errors:** `400` unknown pack · `401` not signed in · `403 account_banned` · `405` not POST · `502` provider or database problem, safe to retry · `503` Razorpay keys missing
- **Used by:** `lib/razorpayService.ts`

### `razorpay-create-subscription`

Website: starts a recurring plan. Grants nothing.

- **Method:** POST
- **Access:** Signed in, not suspended
- **Request:** `productId`, `totalCount?`
- **Response:** `{ subscriptionId, status, shortUrl, keyId, planLabel, amount }`
- **Errors:** `400` unknown plan · `409 active_store_subscription` / `already_subscribed` · `401` not signed in · `403 account_banned` · `405` not POST · `502` provider or database problem, safe to retry · `503` Razorpay keys missing
- **Used by:** `lib/razorpayService.ts`

### `razorpay-verify-payment`

Website: checks the checkout signature, reads order, payment or subscription from Razorpay and grants once.

- **Method:** POST
- **Access:** Signed in, not suspended, owner of the order
- **Request:** `razorpay_payment_id`, `razorpay_signature`, and `razorpay_order_id` or `razorpay_subscription_id`
- **Response:** `{ success, verified, productType, creditsAdded, alreadyProcessed }`
- **Errors:** `202` paid but not confirmed yet · `400` missing field, signature mismatch or final refusal · `403` another account · `401` not signed in · `403 account_banned` · `405` not POST · `502` provider or database problem, safe to retry · `503` Razorpay keys missing
- **Used by:** `lib/razorpayService.ts`

### `razorpay-cancel-subscription`

Website: turns off renewal; access stays until the paid period ends.

- **Method:** POST
- **Access:** Signed in, not suspended
- **Request:** `cancelAtCycleEnd?` (default true)
- **Response:** `{ success, status, cancelAtCycleEnd }`
- **Errors:** `404` no website subscription · `401` not signed in · `403 account_banned` · `405` not POST · `502` provider or database problem, safe to retry · `503` Razorpay keys missing
- **Used by:** `lib/razorpayService.ts`

### `razorpay-webhook`

Razorpay events `subscription.*`, `order.paid`, `refund.processed`. Stored first, processed second.

- **Method:** POST
- **Access:** HMAC-SHA256 over the raw body
- **Request:** Razorpay event, header `x-razorpay-event-id`
- **Response:** `200` with `processed`, `duplicate`, `parked` or `ignored`
- **Errors:** `401` bad signature · `400` not JSON · `405` · `500` not stored, Razorpay sends it again
- **Used by:** —

### `process-billing-events`

Retries stored webhook events with growing pauses, up to 12 times.

- **Method:** POST
- **Access:** Scheduler, every 5 minutes
- **Request:** None
- **Response:** Counts.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

### `reconcile-razorpay-subscriptions`

Reads website subscriptions from Razorpay and grants missed cycles.

- **Method:** POST
- **Access:** Scheduler, hourly
- **Request:** None
- **Response:** Counts.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

### `get-pricing`

Displayed prices for the caller's country. Prices charged are set in the stores and in `razorpayPolicy.ts`.

- **Method:** POST
- **Access:** Guest or signed in
- **Request:** None
- **Response:** `{ country, prices, fallback, source }`
- **Errors:** `500`
- **Used by:** `hooks/usePricing.ts`, `lib/regionalPricing.ts`

### `detect-country`

Stores the account country at first sign-in, then keeps it.

- **Method:** POST
- **Access:** Signed in, not suspended
- **Request:** `billing_country?`
- **Response:** `{ account_country, billing_country, ip_country, locked, mismatch }`
- **Errors:** `401` · `405` · `500`
- **Used by:** `hooks/usePricing.ts`

### `manage-credits`

Reads the balance, spends credits, or adds the reward for a watched ad.

- **Method:** POST
- **Access:** Signed in, not suspended
- **Request:** `action`: `get`, `deduct` (`amount`, `referenceId`, `description`), `add` (ad reward only)
- **Response:** `{ credits, daily_credits, monthly_credits, purchased_credits, bonus_credits }`, plus `ad_rewards_left` for `add`.
- **Errors:** `400` · `401` · `403 account_banned` · `429 daily_limit_reached` / `too_fast` · `503`
- **Used by:** `hooks/useCredits.ts`


## Account and email

### `request-signup`

Email sign-up: creates the unconfirmed account and sends the link through Resend.

- **Method:** POST
- **Access:** Public, rate limited, flag `signup_enabled`
- **Request:** `email`, `password`, `full_name`
- **Response:** Always the same text, so it never reveals whether the address exists.
- **Errors:** `400 invalid_request` · `403 signup_disabled` · `405` · `429` · `502`/`503 email_unavailable`
- **Used by:** `pages/AuthPage.tsx`

### `request-password-reset`

Sends a reset link for signed-out visitors.

- **Method:** POST
- **Access:** Public, rate limited
- **Request:** `email`
- **Response:** Always the same text.
- **Errors:** `400 invalid_email` · `405` · `429` · `503`
- **Used by:** `pages/AuthPage.tsx`

### `auth-email-hook`

Sends Supabase Auth emails with the app's templates.

- **Method:** POST
- **Access:** Signed Auth hook
- **Request:** Auth hook payload
- **Response:** `200`
- **Errors:** `400` · `401` · `500` · `502`
- **Used by:** —

### `send-transactional-email`

Sends one of the registered email templates; the same key is sent once.

- **Method:** POST
- **Access:** Service role for all templates; a signed-in user only for their own welcome email. `verify_jwt` must stay on
- **Request:** `templateName`, `recipientEmail`, `idempotencyKey`, `templateData`
- **Response:** `{ success, … }` or `{ skipped }`
- **Errors:** `400` · `401` · `403` · `405` · `429` · `500` · `503`
- **Used by:** `pages/AuthCallbackPage.tsx`

### `process-email-queue`

Drains the email queues with retries and a dead-letter queue.

- **Method:** POST
- **Access:** Service role. `verify_jwt` must stay on
- **Request:** None
- **Response:** Counts.
- **Errors:** `401` · `403` · `500`
- **Used by:** —

### `preview-transactional-email`

Renders all templates with sample data for the Lovable dashboard.

- **Method:** GET or POST
- **Access:** `LOVABLE_API_KEY`
- **Request:** None
- **Response:** Rendered templates.
- **Errors:** `401` · `500`
- **Used by:** —

### `handle-email-unsubscribe`

Checks and uses an unsubscribe link.

- **Method:** GET, POST
- **Access:** Public with a token
- **Request:** `token` (query or body)
- **Response:** `GET { valid }`, `POST { success }`
- **Errors:** `400` · `404` · `405` · `500`
- **Used by:** `pages/UnsubscribePage.tsx`

### `handle-email-suppression`

Records bounces, complaints and unsubscribes.

- **Method:** POST
- **Access:** Signed webhook
- **Request:** `email`, `reason`
- **Response:** `{ success }`
- **Errors:** `400` · `401` · `405` · `500`
- **Used by:** —

### `send-sip-confirmation`

Email after a SIP plan is created.

- **Method:** POST
- **Access:** Signed in, not suspended
- **Request:** `symbol`, `amount`, `startDate`
- **Response:** `{ success }`
- **Errors:** `400` · `401` · `403` · `500`
- **Used by:** `hooks/useSipData.ts`

### `send-sip-execution`

Email after a SIP instalment.

- **Method:** POST
- **Access:** Scheduler or service role
- **Request:** `userId`, `symbol`, `amount`, `price`, `quantity`, `nextDate`, `executionKey`
- **Response:** `{ success }`
- **Errors:** `400` · `403` · `500`
- **Used by:** functions `sip-cron`

### `send-sip-failure`

Email after a failed SIP instalment.

- **Method:** POST
- **Access:** Scheduler or service role
- **Request:** `userId`, `planId`, `symbol`, `amount`, `reason`, `reasonCode`, `cycleDate`
- **Response:** `{ success }`
- **Errors:** `400` · `403` · `500`
- **Used by:** functions `sip-cron`

### `landing-contact`

Contact form of the old landing page. No caller in the current code.

- **Method:** POST
- **Access:** Public
- **Request:** `name`, `email`, `message`, `company?`, `request_type?`
- **Response:** `{ ok: true }`
- **Errors:** `400` · `405` · `500`
- **Used by:** —

### `purge-account-deletions`

Deletes accounts whose 30-day wait has ended. Cancels a website subscription first and stops if that fails.

- **Method:** POST
- **Access:** Scheduler, daily
- **Request:** None
- **Response:** Counts.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

### `version-check`

The active release for a platform, for the update prompt.

- **Method:** GET or POST
- **Access:** Public
- **Request:** `platform` (body, query or header)
- **Response:** `{ release, server_time }`
- **Errors:** `500`
- **Used by:** `hooks/useUpdateCheck.ts`


## Notifications

### `send-push`

Sends a push and writes the in-app notification, with daily limits and duplicate checks. The rules per message are in `_shared/notifications/policy.ts`; a message of the paid plans (`needsPaidPlan()`) goes only to paying users, whoever calls. `server_track: true` means the inbox row exists already.

- **Method:** POST
- **Access:** Service role for others; an admin for a broadcast; a user only to themself
- **Request:** `user_ids` or `all_users`, `title`, `body`, `data?`, `category`, `phase?`, or `batch[]`
- **Response:** `{ sent, skipped?, … }`
- **Errors:** `400` · `401` · `403` · `500` · `503`
- **Used by:** `components/admin/UserDetailSheet.tsx`, `pages/admin/AdminBroadcastsPage.tsx`; all functions that fill orders, `watch-prices`, `sip-cron` and the `notify-*` jobs. App versions up to 24 December 2026 also call it for the user's own events

### `watch-prices`

Price alerts (shares and crypto) and waiting crypto practice orders while the app is closed. Shares are checked only in their own session; a price older than 25 minutes is not used. Stop-loss and target orders are settled even while trading is paused, new positions are not.

- **Method:** POST
- **Access:** Scheduler, each minute while an alert or a crypto order is active
- **Request:** None
- **Response:** Counts; run records in `notification_job_runs`.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

### `notify-education`

Daily learning tip.

- **Method:** POST
- **Access:** Scheduler, daily 18:30 IST
- **Request:** None
- **Response:** Counts; run records in `notification_job_runs`.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

### `notify-market-sessions`

Messages when a market opens and closes: Indian shares, F&O, commodities, US shares and special sessions such as Muhurat trading, plus the summaries a user chose. What is due, who gets it and the words are decided in `_shared/notifications/marketNotices.ts`, with the times of the shared calendar and in the clock of the user.

- **Method:** POST
- **Access:** Scheduler, every 5 minutes on every day
- **Request:** None. Dry run, sends nothing: `{ "dry_run": true, "at": "2027-10-29T17:15:00+05:30" }`
- **Response:** `{ ok, users, messages: [{ slot, users, title, body }] }`, or `{ skipped: "no_slot_due" }`; run records in `notification_job_runs`.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

### `notify-milestones`

Profit and portfolio milestones, only the highest new one.

- **Method:** POST
- **Access:** Scheduler, daily
- **Request:** None
- **Response:** Counts; run records in `notification_job_runs`.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

### `notify-plan-expiry`

Reminder before a plan ends. A plan that renews by itself gets none; the text follows the way it was bought (`planReminders.ts`).

- **Method:** POST
- **Access:** Scheduler, daily
- **Request:** None
- **Response:** Counts; run records in `notification_job_runs`.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

### `notify-portfolio-movers`

Holdings that moved 3% or more.

- **Method:** POST
- **Access:** Scheduler, hourly in market hours
- **Request:** None
- **Response:** Counts; run records in `notification_job_runs`.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

### `notify-watchlist-movers`

Watchlist symbols that moved 3% or more.

- **Method:** POST
- **Access:** Scheduler, hourly in market hours
- **Request:** None
- **Response:** Counts; run records in `notification_job_runs`.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —


## Admin

Every function goes through `serveAdmin` (`_shared/auth/adminCaller.ts`): signed in, not suspended, and the role or permission named here. Most admin pages call `admin_*` database functions directly; see [ADMIN_AUDIT.md](ADMIN_AUDIT.md).

### `admin-user-ban`

Suspends or restores an account in the database and in Auth.

- **Method:** POST
- **Access:** Permission `users.ban`; staff accounts only by a super admin
- **Request:** `user_id`, `action` (`ban`/`unban`), `reason`, `expires_at?`
- **Response:** `{ ok, action, login_blocked }`
- **Errors:** `400` · `401` · `403` · `500` with the half that did not work
- **Used by:** `components/admin/UserDetailSheet.tsx`, `pages/admin/AdminSecurityPage.tsx`

### `admin-user-delete`

Deletes an account for good. Cancels a website subscription first.

- **Method:** POST
- **Access:** Super admin
- **Request:** `user_id`, `reason`
- **Response:** `{ ok, deleted }`
- **Errors:** `400` · `401` · `403` · `500` not fully deleted, safe to repeat
- **Used by:** `components/admin/UserDetailSheet.tsx`

### `admin-reset-password`

Emails a reset link or sets a new password.

- **Method:** POST
- **Access:** Admin; staff accounts only by a super admin
- **Request:** `user_id`, `mode` (`send_email`/`set_password`), `new_password?`
- **Response:** `{ ok, mode, email }`
- **Errors:** `400` · `403` · `404` · `429` · `502` email not sent
- **Used by:** `components/admin/UserDetailSheet.tsx`

### `admin-api-health`

Pings each connected service. Never returns keys or provider data.

- **Method:** POST
- **Access:** Super admin
- **Request:** None
- **Response:** `{ checks[], generated_at }`
- **Errors:** `500`
- **Used by:** `pages/admin/AdminApiKeysPage.tsx`

### `admin-api-settings-env`

Shows which server secrets are set, or one value after a confirmation (logged).

- **Method:** POST
- **Access:** Super admin
- **Request:** `reveal?`
- **Response:** `{ env }` or `{ key, value }`
- **Errors:** `404` unknown key
- **Used by:** `pages/admin/AdminApiKeysPage.tsx`


## Website and sharing

### `share-preview`

Link preview for social networks; sends people on to the app.

- **Method:** GET
- **Access:** Public
- **Request:** `?kind=`, `?id=`
- **Response:** HTML
- **Errors:** `400`
- **Used by:** `lib/shareAsset.ts`

### `og-image`

Preview image (SVG) for a page.

- **Method:** GET
- **Access:** Public
- **Request:** `?kind=`, `?symbol=`, `?title=`, `?subtitle=`, `?badge=`
- **Response:** SVG 1200×630
- **Errors:** `500`
- **Used by:** `lib/seo/seoConfig.ts`; functions `render-seo-page`

### `render-seo-page`

Ready HTML for a public page. No caller found in the app or in the scheduler.

- **Method:** GET
- **Access:** Public
- **Request:** `?path=`, `?nocache=`
- **Response:** HTML
- **Errors:** `400` · `404`
- **Used by:** —

### `seo-keyword-expansion`

Adds search terms from Search Console to `seo_pages`.

- **Method:** POST
- **Access:** Scheduler, daily
- **Request:** None
- **Response:** Counts.
- **Errors:** `401` untrusted caller · `500` the run failed
- **Used by:** —

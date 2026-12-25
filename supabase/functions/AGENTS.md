# Backend rules (`supabase/functions/`)

Read [../../AGENTS.md](../../AGENTS.md) first. All functions are described in [docs/API_DOCUMENTATION.md](../../docs/API_DOCUMENTATION.md), tables and jobs in [docs/DATABASE.md](../../docs/DATABASE.md), payments in [docs/PAYMENT_DOCUMENTATION.md](../../docs/PAYMENT_DOCUMENTATION.md). Each line below is a rule with its reason; change the line together with the code.

## Every function

- Pick a guard before writing logic: authenticateRequest or authenticateOptional (_shared/edgeGuard.ts) for users, serveAdmin (_shared/auth/adminCaller.ts) for staff, serveCustomer (_shared/payments/razorpayHttp.ts) for website payments, rejectUntrustedJobCaller (_shared/auth/cronGuard.ts) for jobs, a signature for webhooks.
- send-transactional-email and process-email-queue read the role from a token without checking its signature; they are safe only with verify_jwt = true in supabase/config.toml (src/test/emailFunctionGateway.test.ts).
- Feature switches are checked with featureOn() and aiPaused() from _shared/featureFlags.ts, because old app versions do not know a new switch. Paused AI answers 423 AI_PAUSED.
- Never return provider or database error text to a user; log it and answer in plain words.
- Installed apps are weeks behind. Ignore request fields you no longer need, and keep old answer fields.
- Modules the app or its tests import (options/, replay/, market/, tradingCalendar.ts, ai/modelPolicy.ts, payments/*Policy.ts) stay free of Deno, npm URLs and network calls.

## Payments

- Decisions live in payments/googlePlayPolicy.ts, applePolicy.ts and razorpayPolicy.ts, with tests. What a customer gets comes from the store's answer or from the notes our server wrote into the Razorpay order, never from the request.
- Not confirmed means stored as pending and nothing granted. A temporary error answers so that the sender tries again (503 for Google, 500 for Apple); Razorpay events are stored first and repeated by process-billing-events.
- Grant only through process_google_play_payment (Google and website) and process_apple_payment. One key per purchase or period: the Play token, apple:<transaction>, the Razorpay payment id, razorpay:<subscription>:<period start>.
- google_play_purchases also holds website periods; Google jobs filter razorpay:% out.
- Refunds go through reverse_topup_purchase or the state functions, which touch only the refunded purchase.
- A Razorpay subscription is paid only when it is active or completed and has a charged cycle; authenticated is just a saved payment method.
- Log purchase tokens only through maskToken().
- Run npx vitest run src/test/payments after a change. fakeBackend.ts runs the real handlers; extend it instead of copying logic into a test.

## Trading

- A waiting order ends by orderEndsAt() (_shared/market/orderLifetime.ts) before price or market hours are looked at, because an order without a price otherwise kept its cash locked for ever.
- One run may call other functions of the project about 30 times a minute, nested calls included; then fetch throws RateLimitError. A job that loops over users needs a limit per run (PLANS_PER_RUN in sip-cron), because the first live SIP run lost its prices that way.
- A crypto price that moves practice money comes from freshCryptoUsd() (_shared/market/cryptoPrice.ts): two Binance addresses and a maximum age, because a delisted pair keeps answering with its last price for ever.
- Symbols go through renamedSymbol() and providerSymbol() (_shared/market/symbols.ts). A symbol that exists in India and the US is refused, never priced with the other market.
- Prices in jobs are converted to account rupees before they are stored.
- Milestones start above the starting cash, and only the highest one is announced.
- An option buyer pays the premium and blocks no margin (_shared/options/ledger.ts).
- Every F&O fill goes through executeFnoOrder() (_shared/options/ledger.ts) and then afterPositionsClosed(), never through openFnoPosition() directly: it closes the opposite lots first, and orders that protected them end. src/test/fnoMatching.test.ts has the cases.
- Ask isMarketOpenFor(inst, now) and sessionCloseMs() (_shared/options/instruments.ts), not one clock for all of F&O: NSE and BSE close at 15:45, commodities at 23:30 or 23:55, and the exchange has moved this twice in 2026.
- F&O fills use the exchange price of the contract (withExchangePrices), never a formula; hasContractPrice() stops an order without one.
- A function that only reads prices uses priceRateLimit() and authenticateOptional(): both wait at most 2 seconds for the database. Pass needsCaller = true when the answer depends on the account.
- A crypto order is settled only by settleCryptoOrder() (_shared/market/cryptoOrders.ts), for the app and for watch-prices, so both use the same price rules.
- A GTT ends with its contract at the latest and stops with the trading pause switch.

## Accounts and staff

- Account deletion goes only through deleteAccount() (_shared/accountDeletion.ts): website subscription first, then files and tables, the sign-in account last. A new table with user data and no foreign key belongs in PERSONAL_TABLES.
- Staff actions write an audit entry (writeAudit). Only a super admin may change another staff account.
- Password emails go through _shared/auth/recoveryEmail.ts and always give the same answer, so nobody can test which addresses exist.
- manage-credits adds credits only for a watched ad: 1 credit, daily limit, minimum pause.

## Notifications, email and market data jobs

- Whether a message may be switched off, its Android channel and the daily limit are decided in _shared/notifications/policy.ts and nowhere else.
- A sender whose inbox row is written by the database or by itself passes server_track: true. Without it send-push takes that row for a push that was already sent and sends nothing; fills never arrived because of this.
- Money in a message carries one sign and the currency of the order, and a loss is called a loss.
- Notification timings and default schedules live in shared notifications/timing.ts and feed Settings, onboarding and session/mover jobs; every scheduled push must map to a Settings toggle (no substitute or digest pushes); existing cron jobs are rescheduled in place without changing their authenticated commands or increasing cadence, keeping user-visible times and dispatch aligned.

- Generation entrypoints append shared ai/writingQuality.ts rules after purpose/tier/language instructions; perform evidence then editorial checks in the same call, preserving providers, schemas, compliance and billing. Additional model reviews require explicit opt-in because quality rules must not multiply paid calls.

- Notification jobs target recipients through keyset-paged database functions (notif_eligible_devices, watchlist/portfolio mover RPCs, milestone candidate RPCs) and record each run in notification_job_runs; a failed lookup marks the run failed and is never reported as zero recipients, because silent empty results hid delivery failures.
- Server-side stock prices for alert jobs go through _shared/market/batchQuotes.ts (Yahoo spark, max 20 symbols per request) and symbols resolve through _shared/market/symbols.ts (stock master exchange, never blind suffixes); missing prices are reported, never treated as not-moving.
- Market open/close alert targeting pre-filters due users in the database (market_session_due_users) from exchange/IST-anchored slot conditions, then applies the unchanged per-user logic, so only users with a due slot are read.
- All-user (broadcast) sends with a dedupe_key are tracked in push_alerts/push_deliveries keyed by alert+user+device; a completed alert never re-sends and a failed/partial one resumes delivering only to devices without a sent record (capped attempts), so partial failures neither duplicate nor drop pushes.
- Milestone USD conversion uses a live rate or a cached rate within a fixed freshness limit, never a hardcoded fallback; when unavailable, USD-dependent users are deferred and the profit checkpoint holds.
- Tracked broadcast sends are claimed atomically through push_alert_claim (insert-or-conditional-update with an owner token and a lease) and status writes require the owner token, so simultaneous resumes can never send to the same device twice; untracked sends retry transient FCM errors once inline instead of queueing to the deprecated pending_push_notifications table, which had no worker.
- Jobs that send one personal push per user (movers, milestones) queue them through createPushBatcher and send-push `batch` requests (max 50 items) instead of one invoke per user, because the platform rate-limits function-to-function calls (~30 per trace) and every call past that limit failed.
- Scheduler-only Edge Functions (order filling, notify-*, reconcile-*, account purge, data-maintenance jobs, billing/purchase retry workers) gate every request through _shared/auth/cronGuard.ts (service-role key or x-cron-secret from public.get_cron_secret()), and their pg_cron jobs send that header; user-facing functions that spend money (AI, logo seeding) require a signed-in user plus per-user rate limits; the anon key alone is never enough, because it ships in every app bundle.
- App emails go only through send-transactional-email, which rejects the public anon key, lets signed-in users trigger only their own welcome email, and claims each logical email once in email_dispatches (keyed by an event-derived idempotency key, owner token + lease, unknown outcomes never resent after Resend's 24h dedupe window), because the anon key ships in every bundle and request-level logging double-counted retries.
- Apple JWS verification (_shared/apple-payments.ts) pins Apple Root CA - G3 by a hard-coded SPKI hash (never a runtime download that can fail open) and is covered by src/test/payments/appleFlow.test.ts; Apple purchases are credited to the signed appAccountToken owner, because a hand-rolled DER parser bug silently rejected every real Apple transaction.
- F&O practice orders (limit/bracket, DAY/IOC) live in fno_orders and their locked funds in the account ledger's blocked total; fno-paper prices every fill with the shared options model, and ledger, orders and closed-trade rows commit together through fno_commit_order_account (version-checked), so locks, fills and P&L can never diverge.
- Load and save an F&O account only with loadFnoAccount and commitFnoAccount (_shared/options/accountStore.ts). The cash comes from portfolio_balance, and the commit sends the cash it started from, so stock and crypto trades in between are kept. Null means: load again. src/test/fnoAccountStore.test.ts fails on direct access.
- fno-settle-expiries (scheduler-only, after each session close plus a morning catch-up) is the source of truth for expiry settlement and DAY-order expiry via the shared _shared/options/settlement.ts; fno-paper's on-load settlement is only a fallback, and both resolve expiry to the actual last trading day from the admin holiday calendar.
- F&O functions load admin flags, contract specs and holidays through _shared/options/runtime.ts (short cache, last-good fallback to built-in defaults), so admin edits apply without redeploys and config outages never block settlement.


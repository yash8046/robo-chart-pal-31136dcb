# Architecture

How Algo Insight is built and how its parts work together. For commands and rules see [AGENTS.md](../AGENTS.md); for endpoints [API_DOCUMENTATION.md](API_DOCUMENTATION.md); for tables [DATABASE.md](DATABASE.md).

- [System](#system) · [App](#app) · [Backend](#backend) · [Sign-in](#sign-in) · [Practice trading](#practice-trading)
- [F&O and replay](#fo-and-replay) · [AI](#ai) · [Payments](#payments) · [Notifications and email](#notifications-and-email)
- [Admin](#admin) · [Outside services](#outside-services) · [Native apps](#native-apps) · [Design principles](#design-principles)

## System

```mermaid
flowchart TB
  subgraph Clients["One React code base"]
    WEB["Website"]
    AND["Android (Capacitor)"]
    IOS["iOS (Capacitor)"]
    SEO["Public pages (separate router)"]
  end
  CF["Cloudflare proxy<br/>api.algoinsight.in"]
  subgraph Cloud["Supabase (two projects, see below)"]
    AUTH["Auth"]
    DB[("Postgres with<br/>row level security")]
    FN["88 Edge Functions"]
    CRON["pg_cron"]
    ST["Storage"]
  end
  subgraph Ext["Outside services"]
    MKT["Yahoo · Binance ·<br/>Indian market data"]
    PAY["Google Play · App Store ·<br/>Razorpay"]
    AI["Lovable AI gateway"]
    MSG["Firebase · Resend"]
    ADS["AdMob"]
  end
  WEB & AND & IOS --> AUTH
  WEB & AND & IOS -- "tables, few functions" --> DB
  WEB & AND & IOS --> CF --> FN
  SEO --> FN
  AND & IOS --> ADS
  AND & IOS --> PAY
  WEB --> PAY
  FN --> DB
  FN --> ST
  FN --> MKT & AI & MSG & PAY
  PAY -- "webhooks" --> FN
  CRON -- "x-cron-secret" --> FN
  CRON --> DB
```

### Two backends

The project is moving from Lovable Cloud to an own Supabase project. Both are live, with **separate** users, data, secrets and scheduled jobs since the copy in early December 2026. Nothing is synchronised between them.

| | Own Supabase project | Lovable Cloud |
|---|---|---|
| Reference | `oeizvgtxbhpjleqisiee` | `wfqgedgfwyfnqporblww` |
| Used by | Every build from this repository since 4 December 2026 (`.env`), so the current Android and iOS apps and local development | The published website algoinsight.in and older installed apps |
| Functions and migrations | Supabase CLI or dashboard | Lovable agent |
| Scheduled jobs | Since 24 December 2026: limit orders (`execute-limit-orders-hourly-24x7`), SIPs (`sip-india-execution`, `sip-us-execution`, `sip-crypto-due`) and, while needed, `fno-check-orders` and `gtt-eval` | 41 jobs |
| Secrets | Only market data and AI are set | Complete |

What is still missing on the own project, from the checklist in [docs/16-lovable-independence.md](16-lovable-independence.md):

- **Secrets** for Google Play, App Store, Razorpay, Resend and Firebase. Without them purchases stay "pending", and email and push are not sent.
- **Scheduled jobs:** purchase reconcilers, clean-up. Jobs for after-market orders and price alerts run since 24 December 2026; those for F&O expiry and plan reminders exist, but wait for a gateway setting (AGENTS.md, Known limits).
- **Apple sign-in on Android and the web** needs the OAuth secret in Authentication → Providers → Apple. iOS works with the bundle id alone.
- **Store and payment webhooks** must point to the backend that the app uses.
- The **website** still has to be published from this code.

Before the notification jobs are switched on there, switch them off on Lovable Cloud: both databases hold the same device tokens, so people would get every push twice.

There is no staging copy.

## App

### Start

1. `src/main.tsx` installs the fetch interceptor, marks the platform on `<html>`, starts billing recovery, ads settings and the price prefetch, and mounts React.
2. `src/App.tsx` sets up the providers and the router: `HashRouter` for the app, so it works inside a native WebView; `BrowserRouter` only for the public website pages, which are left out of native builds.
3. `AuthContext` restores the session. A returning user sees the last known data at once; it is checked in the background.
4. The native splash is hidden only after React has painted its own splash surface. That one stays until the account and the first screen are ready, and waits at most 0.9 seconds for prices.
5. What the first screen does not need (assistant, popups, F&O order watcher, achievement check, device database, sign-in page) loads afterwards: `components/AfterStart.tsx`, `lib/lazyWithRetry.ts`, `lib/localDb/deviceRepo.ts`. On phones the other tabs are then loaded one at a time while the app is idle.

### Layers

```mermaid
flowchart LR
  P["pages/"] --> C["components/"]
  P --> H["hooks/"]
  C --> H
  H --> ST["stores/ (Zustand)"]
  H --> RQ["React Query"]
  ST --> L["lib/"]
  RQ --> L
  L --> LDB[("Dexie<br/>on the device")]
  L --> SB["integrations/supabase"]
  L -. "pure modules" .-> SH["supabase/functions/_shared"]
```

| Module | Responsibility |
|---|---|
| `stores/tradingStore.ts`, `stores/cryptoStore.ts` | Practice account, positions, orders for stocks and crypto |
| `stores/liveMarketStore.ts` | Live prices shared by all screens |
| `stores/updateStore.ts` | Update prompt |
| `lib/localDb/` | On-device ledger, choice of ledger, move to the cloud |
| `lib/stocks/`, `lib/priceSource.ts`, `lib/yahooFinance.ts`, `lib/binanceApi.ts` | Price sources |
| `lib/fno/`, `lib/replay/` | F&O client, replay repository |
| `lib/billingService.ts`, `lib/appleBillingService.ts`, `lib/razorpayService.ts` | One per store |
| `lib/adService.ts`, `services/adDecisionEngine.ts` | Ads and when they may appear |
| `lib/fetchInterceptor.ts` | Proxy routing, version headers, marks critical requests |
| `workers/backtest.worker.ts` | Backtests away from the main thread |

### Screens

| Area | Routes |
|---|---|
| Markets | `/`, `/crypto`, `/us-market`, `/mcx`, `/gainers`, `/losers`, `/stock/:symbol`, `/crypto/:pair`, `/recommendations`, `/crypto-recommendations` |
| Portfolio | `/portfolio`, `/portfolio/performance`, `/portfolio/stocks/performance`, `/portfolio/crypto/performance`, `/sip` |
| Charts and tests | `/charts`, `/backtest`, `/tools/custom-backtest`, `/tools/preset-backtest`, `/strategy-builder` |
| F&O | `/fno`, `/fno/market`, `/fno/:kind` |
| Tools | `/tools` and `/tools/` `journal`, `baskets`, `margin`, `breadth`, `dii-fii`, `heatmap`, `market-timings`, `text-size`, `ticker-tape`, `global-indices`. `fno-search` leads to `/fno`, where the search is |
| Account | `/profile`, `/settings`, `/credits`, `/support`, `/privacy`, `/terms`, `/disclaimer` |
| Sign-in | `/login`, `/auth`, `/auth/callback`, `/native-auth`, `/verify-email`, `/reset-password`, `/banned` |
| Admin | `/admin/*`, see [ADMIN_AUDIT.md](ADMIN_AUDIT.md) |
| Shared links | `/r/:kind/:id` |

### How the app talks to the backend

| Way | Used for | Protection |
|---|---|---|
| Tables through `supabase-js` | Reading own data, settings, watchlist, SIP plans, journal | Row level security |
| Database functions (`rpc`) | Limit orders, account setup, progress, AI job records, admin pages | Checks inside the function |
| Edge Functions | Trades, payments, AI, market data, email, push | `_shared/edgeGuard.ts` and friends |
| Realtime | Positions, orders, notifications, flags | Row level security |

All Edge Function calls go through `api.algoinsight.in/fn/<name>` when `VITE_MARKET_API_BASE` is set, and straight to Supabase on localhost.

**When something is slow or fails**

| Step | Where | What happens |
|---|---|---|
| Time limit | `lib/requestLimits.ts`, applied in `lib/fetchInterceptor.ts` | Prices 10 to 15 seconds, tables 12, heavy tools 25. No limit for orders, payments, AI and every write |
| Second try | `lib/stocks/marketClient.ts`, `lib/yahooFinance.ts`, `lib/fno/liveRequest.ts` | After no answer or a server fault, not after a refusal |
| Automatic reload | `hooks/useAutoRetry.ts` in `ChartLoading` and `StockDetailPage` | After 3 and 8 seconds, and when the connection or the app comes back |
| Server side | `_shared/withinTime.ts`, `priceRateLimit()` in `_shared/edgeGuard.ts` | A price waits at most 2 seconds for the database. After a late answer the database is not asked for 20 seconds: a signed-in caller then counts as a guest and the rate limit is kept in memory |

`fno-replay` always checks the caller, because its answers depend on the account.

## Backend

```mermaid
flowchart LR
  REQ["Request"] --> G{"Who calls?"}
  G -- "user" --> A["authenticateRequest<br/>session + not suspended"]
  G -- "guest allowed" --> O["authenticateOptional<br/>limit by hashed IP"]
  G -- "staff" --> S["serveAdmin<br/>role or permission"]
  G -- "website buyer" --> C["serveCustomer"]
  G -- "scheduler" --> K["cronGuard<br/>x-cron-secret or service role"]
  G -- "webhook" --> W["signature check"]
  A & O & S & C & K & W --> V["validate input"] --> L["rate limit, switches"] --> D["shared logic"] --> R["database function<br/>as service role"]
```

Shared folders in `supabase/functions/_shared/`:

| Folder | Content |
|---|---|
| `auth/` | Staff check, scheduler check, Google token check, recovery email |
| `payments/`, `google-play-payments.ts`, `apple-payments.ts` | Rules, store clients, event inbox, reconcilers |
| `options/` | Black-Scholes, chain, F&O orders, ledger, settlement, margin |
| `replay/` | Replay engine and historical days |
| `fno/`, `stocksData/`, `upstream/` | Market data adapters |
| `market/`, `tradingCalendar.ts`, `tradingCharges.ts` | Symbols, prices, order end, holidays, charges |
| `ai/`, `aiCredits.ts`, `aiTier.ts` | Model policy, writing rules, charging |
| `notifications/`, `transactional-email-templates/`, `email-templates/` | Messages |
| `edgeGuard.ts`, `withinTime.ts`, `featureFlags.ts`, `apiSettings.ts` | Guard, waiting with a limit, switches, settings |

**Scheduled work** runs from `pg_cron`: orders every 5 minutes, F&O each minute while needed, SIPs, reminders, payment checks every hour, clean-up at night. The list is in [DATABASE.md](DATABASE.md#scheduled-jobs).

## Sign-in

Supabase Auth with email, Google and Apple. Guests can use the app without an account; their data stays on the device.

```mermaid
sequenceDiagram
  participant U as User
  participant App
  participant F as request-signup
  participant Auth as Supabase Auth
  participant M as Resend
  U->>App: email, password, name
  App->>F: sign-up
  F->>Auth: create unconfirmed account and link
  F->>M: send link to our own page
  F-->>App: always the same answer
  U->>App: opens /verify-email
  App->>Auth: verify one-time token
  Auth-->>App: session
  App->>App: onboarding, then account country is fixed
```

| Case | How |
|---|---|
| Google on the web | OAuth redirect to `/auth/callback` |
| Google, native | Native sign-in, ID token exchanged with Supabase |
| Apple on iOS | Native sheet, ID token |
| Apple on Android | PKCE. The website page `/auth/callback?native=1` passes only the one-time code back to the app |
| Password reset | `request-password-reset`, own page, one-time token |
| Suspended account | Auth ban plus `user_bans`; tables, functions and triggers refuse it |
| Staff | `user_roles` + `role_permissions` |

## Practice trading

```mermaid
flowchart TD
  T["User places a trade"] --> Q{"tradingLedger()"}
  Q -- "guest, or free account without cloud trades" --> DEV["Ledger on the device<br/>(Dexie)"]
  Q -- "paid plan, or cloud trades exist" --> PT["paper-trade"]
  Q -- "cannot check" --> ERR["Stop with a message"]
  PT --> PR["Price from Yahoo or Binance"]
  PR --> RPC["pt_* function<br/>locks the cash row"]
  RPC --> DB[("balance, positions, trades")]
  DB -- realtime --> APP["All open screens"]
  LIM["Limit order"] --> MOVE["moveToCloudLedger"] --> PL["place_limit_* function"] --> LO[("limit_orders")]
  LO --> JOB["execute-limit-orders<br/>every 5 minutes"] --> RPC
```

- Amounts are account rupees in one cash pool. Reserved cash of waiting orders is `locked_balance`.
- A trade id from the app makes a double tap or a repeat harmless.
- Waiting orders end by one rule for app and job (`_shared/market/orderLifetime.ts`), also when a price is missing.
- After an upgrade `migrate-local-data` moves the device ledger to the cloud once and adds the *change* in cash.
- **SIP:** `sip-cron` buys on the due date through `execute_sip_allocation`, shares only while the exchange is open (`isStockSessionOpen`, holidays included). A missed date buys once, later, at the price of that moment; sales go through `paper-trade`, or wait as an order while the market is closed.

## F&O and replay

```mermaid
flowchart LR
  SRC["Market data provider"] --> ING["Shared read with lease<br/>and short cache"]
  ING --> LIVE["fno-live"] & STR["fno-stream"]
  LIVE & STR --> UI["Chain, futures, ticket"]
  UI --> FP["fno-paper / gtt"]
  SPEC[("fno_instrument_specs<br/>trading_holidays")] --> FP & RP
  SRC -->|"price of each contract"| FP
  BS["options/math.ts<br/>Black-Scholes"] --> RP["Replay engine"]
  FP --> ACC[("fno_paper_accounts<br/>fno_orders")] --> CASH[("portfolio_balance<br/>shared cash")]
  CR["Jobs: fno-check-orders, gtt-eval,<br/>amo-release, fno-settle-expiries"] --> ACC
  DAY["fno-replay-ingest"] --> RD[("replay_datasets")] --> RP
```

- The account row has a `version`; every write names the version it read, so two devices cannot overwrite each other.
- Cash is shared with stocks and crypto. A commit locks the cash row first, adds its own change and recalculates the reserved cash, so a stock trade in between is kept. If that trade used the money, the commit is refused and the function loads again.
- An option buyer pays the premium. A seller and a futures position block margin.
- Prices on live screens and in fills come from the exchange feed only. No price means a dash and no order; the order sheet and held positions show a calculated value marked as an estimate after 6 seconds. Greeks, margin and replay are calculated.
- After the close the source sends the exchange's closing average; `_shared/fno/lastTrades.ts` replaces it with the last trade, which is what NSE and charts show.
- Trading hours: `sessionCloseMs()` in `_shared/options/instruments.ts`. NSE and BSE until 15:45 since 7 December 2026 (15:40 from 3 August, 15:30 before), index contracts until 15:30 on their expiry day, MCX until 23:30 in US summer time and 23:55 in winter.
- The start screen loads behind the splash (`lib/fno/warmup.ts`).
- Replay stores only real candles of the underlying; option prices are computed on load. Replay trades stay on the device.
- `VITE_FNO_SUPABASE_URL` names the project for market data, today the main one. Accounts and orders always stay in the main project.

## AI

```mermaid
sequenceDiagram
  participant App
  participant Fn as AI function
  participant DB
  participant GW as AI gateway
  App->>Fn: question and indicators
  Fn->>DB: session, switches, limits, enough credits?
  Fn->>GW: fixed model, writing and safety rules
  GW-->>Fn: answer
  Fn->>Fn: check that it is usable
  Fn->>DB: consume credits (once per key), usage log
  Fn-->>App: answer and remaining credits
```

No usable answer means no charge. The model is fixed in `_shared/ai/modelPolicy.ts`; settings with other models are refused. When the AI fails, the app shows its own rule-based reading, clearly without storing or charging it.

## Payments

```mermaid
flowchart LR
  subgraph Android
    GP["Play Billing"] --> VP["verify-payment"]
  end
  subgraph iOS
    SK["StoreKit 2"] --> VA["verify-apple-purchase"]
  end
  subgraph Website
    RZ["Razorpay Checkout"] --> VR["razorpay-verify-payment"]
  end
  VP --> G["Google Play API"]
  VA --> A["App Store Server API"]
  VR --> R["Razorpay API"]
  HOOK["Webhooks"] --> INBOX["Check with the store again"]
  RECON["Hourly checks"] --> INBOX
  G & A & R & INBOX --> SQL["process_* database functions<br/>one grant per purchase"]
  SQL --> E[("user_entitlements · user_subscriptions ·<br/>credits · purchases")]
  E --> ALL["Same plan on every device"]
```

Full description: [PAYMENT_DOCUMENTATION.md](PAYMENT_DOCUMENTATION.md).

## Notifications and email

- **Push:** jobs pick recipients with paged database functions, send in batches of up to 50 through `send-push`, and note each run in `notification_job_runs`. Broadcasts are tracked per device, so a repeat sends only what is missing. Quiet hours and daily limits apply.
- **Links** in a push open through `src/lib/deepLink.ts`.
- **Email:** only through `send-transactional-email` and the auth functions, delivered by Resend, one claim per event in `email_dispatches`.

## Admin

`/admin` is part of the same app, loaded only when opened. `AdminGuard` reads the roles, `AdminLayout` builds the menu from them, and the server checks each request again.

```mermaid
flowchart LR
  PG["Admin page"] --> H["useAdminList · adminRequests"]
  H -- "read and most changes" --> RPC["admin_* database functions<br/>assert_permission()"]
  H -- "settings" --> TB["Tables with staff policies"] --> TR["audit trigger"]
  H -- "accounts, keys, health" --> FN["admin-* functions<br/>serveAdmin()"]
  RPC & FN & TR --> LOG[("admin_audit_logs")]
```

| Role | Can |
|---|---|
| support | Read users, credits, broadcasts, bans; resolve reports |
| moderator | Read users and bans; suspend users; resolve reports |
| analyst | Read revenue, statistics, AI use, credits, audit log |
| admin | All reading; flags, F&O settings, experiments, displayed prices, ads, promos, releases; suspend users; plan, password and practice bonus of a user; stop a deletion |
| super_admin | Everything, and alone: credits, sending broadcasts, API keys, schedules, roles, other staff accounts, deleting an account or a flag |

## Outside services

| Service | Used for | If it fails |
|---|---|---|
| Yahoo Finance, Binance | Prices, candles | Typed "unavailable"; no trade without a price |
| Indian market data provider, Moneycontrol | Quotes, depth, option chain, money flow | Fallback to Yahoo where possible, else "unavailable" |
| Google Play, App Store, Razorpay | Purchases | Stored as pending, retried by a job |
| Lovable AI gateway | AI | Error without a charge |
| Firebase | Push, analytics on Android and web | Run is marked as failed |
| Resend | Email | Attempt is logged, sent once |
| AdMob, with Meta and Unity as bidders | Ads for free accounts | No ad |
| Firecrawl, Wikipedia | Logos | Letter instead of a logo |
| Cloudflare | Proxy | The address is fixed at build time, so an outage affects installed apps |

## Native apps

- `npm run android:sync` and `npm run ios:build` build with `CAP_BUILD=1` and copy `dist` into the project. The app does not load the website, so publishing the website does not update it.
- Own Android plugins are in `android/app/src/main/java/com/algo/insight/` (billing, ads, splash, link guard), iOS plugins in `ios/App/App/`.
- `scripts/patch-*.mjs` change some plugins after `npm install`. They check exact versions and fail loudly.
- Release settings: AGP 9, Gradle 9.1, shrinking on; see [docs/19-android-dex-optimization.md](19-android-dex-optimization.md) and [docs/40-ios-privacy.md](40-ios-privacy.md).

## Design principles

1. The server decides about money, prices and access.
2. Real data or "unavailable", nothing in between.
3. A repeat is harmless: trades, payments, credits, emails and pushes carry a key.
4. A failure keeps the last good state and offers a retry.
5. App and backend share pure modules instead of copies.
6. Settings that change often (contract terms, holidays, flags) are data, not code.

# Algo Insight — instructions for AI agents and developers

Read this file before you change anything. It is the single starting point; every other document is linked from here. `CLAUDE.md` only points to this file.

**This repository is public on GitHub.** Never commit keys, tokens, user data, revenue figures or a description of a weakness that is still open in production.

- [Critical rules](#critical-rules-for-future-ai-agents) · [What the app is](#what-the-app-is) · [Documents](#documents) · [Architecture in short](#architecture-in-short)
- [Folders](#folders) · [Run, build, test, deploy](#run-build-test-deploy) · [Environment variables](#environment-variables)
- [Conventions](#conventions) · [Security](#security) · [Business rules](#business-rules) · [Pitfalls](#pitfalls) · [Known limits](#known-limits) · [Architecture decisions](#architecture-decisions)

## CRITICAL RULES FOR FUTURE AI AGENTS

1. Read this file before modifying anything.
2. Inspect existing implementations before creating new ones.
3. Avoid duplicate components, services, functions, and APIs.
4. Preserve existing business logic.
5. Never hardcode credentials or secrets.
6. Never bypass authentication or authorization.
7. Never introduce breaking changes without understanding dependencies.
8. Update documentation whenever architecture or behavior changes.
9. Run relevant tests after modifications.
10. Verify payment flows before declaring payment functionality fixed.

And for this project in particular:

11. Read `src/AGENTS.md` before editing the app and `supabase/functions/AGENTS.md` before editing the backend.
12. There are two live backends and no staging, see [Two backends](ARCHITECTURE.md#two-backends). Say which one you mean before you change or measure anything. Do not write to production data, apply a migration or deploy a function without the owner's approval.
13. Never delete user data, and never edit purchase or credit records to make something look right.
14. Never fake a payment, a price, a candle or a test result. Missing data is shown as missing.
15. Several people and agents work in the same folder. Look at `git status` first and leave changes that are not yours alone.

## What the app is

Algo Insight teaches trading with virtual money. Beginners can practise Indian and US stocks, crypto and F&O (futures and options), replay past days candle by candle, test strategies on history and ask an AI to explain a chart. The problem it solves: most tools for Indian retail traders are paid, web-only, or put a beginner straight into real money.

It runs as a website (algoinsight.in), an Android app and an iOS app (`com.algo.insight`) from one React code base. It earns money with subscriptions, credit packs and ads. It is not a broker: no real order ever leaves the app, and texts never recommend a trade.

## Documents

| File | Read it for |
|---|---|
| [README.md](README.md) | Setup and overview |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System, modules, flows, diagrams |
| [API_DOCUMENTATION.md](API_DOCUMENTATION.md) | All 87 backend functions |
| [DATABASE.md](DATABASE.md) | Tables, functions, jobs, migrations |
| [PAYMENT_DOCUMENTATION.md](PAYMENT_DOCUMENTATION.md) | Google Play, App Store, Razorpay |
| [ADMIN_AUDIT.md](ADMIN_AUDIT.md) | Every admin page |
| [PAYMENT_AUDIT.md](PAYMENT_AUDIT.md) | Payment checks, results, what is unverified |
| [PROJECT_AUDIT_REPORT.md](PROJECT_AUDIT_REPORT.md) | Audit of December 2026, open points, release order |
| [src/AGENTS.md](src/AGENTS.md), [supabase/functions/AGENTS.md](supabase/functions/AGENTS.md) | Detailed rules for app and backend |
| [docs/](docs) | Older topic files (trading, notifications, F&O, iOS, website). Where they differ from the files above, the files above are right |

## Architecture in short

```text
Web, Android, iOS (one React app)
   │  supabase-js: tables with row level security, a few database functions
   │  functions.invoke: everything that costs money or needs a trusted price
   ▼
Supabase: Auth · Postgres · 87 Edge Functions · pg_cron · Storage
   │  (app builds: own project · published website and older apps: Lovable Cloud)
   │
   ├─ Prices: Yahoo, Binance, Indian market data provider
   ├─ Payments: Google Play, App Store, Razorpay
   ├─ AI: Lovable gateway (Gemini)
   └─ Messages: Firebase (push), Resend (email)
```

| Part | Technology |
|---|---|
| App | React 18, TypeScript 5, Vite 5, Tailwind 3, shadcn/ui, Zustand, React Query, i18next (13 languages), lightweight-charts, recharts (admin) |
| Device storage | Dexie (IndexedDB), localStorage, Capacitor Preferences |
| Native | Capacitor 8.2 · Android min SDK 24, target 36 · iOS 15+ |
| Backend | Supabase Edge Functions (Deno), Postgres 17 |
| Tests | Vitest 3 with jsdom |

Details and diagrams: [ARCHITECTURE.md](ARCHITECTURE.md).

## Folders

| Path | Content |
|---|---|
| `src/App.tsx` | All routes. `HashRouter` for the app, `BrowserRouter` only for the public website |
| `src/pages/` | Screens; `admin/` and `tools/` have their own folders |
| `src/components/` | UI by area; `ui/` holds the base components |
| `src/lib/` | Logic without UI: `fno/`, `stocks/`, `replay/`, `tools/`, `localDb/`, `seo/`, billing, ads |
| `src/hooks/`, `src/stores/`, `src/contexts/` | Data hooks, Zustand stores, sign-in and connection state |
| `src/integrations/supabase/` | Clients and generated types (do not edit `types.ts`) |
| `src/test/` | All tests |
| `supabase/functions/` | One folder per function; shared code in `_shared/` |
| `supabase/migrations/`, `drizzle/migrations/` | Database history, see [DATABASE.md](DATABASE.md#migrations) |
| `android/`, `ios/` | Native projects with own plugins (billing, ads, link guard) |
| `cloudflare-worker/` | Proxy `api.algoinsight.in` for market data and functions |
| `scripts/` | Sitemap, native patches, size checks |
| `docs/` | Topic documents |

**Shared by app and backend:** the app imports pure modules straight from `supabase/functions/_shared/` (`options/`, `replay/`, `market/`, `tradingCalendar.ts`, `ai/modelPolicy.ts`). Two files exist twice and must be changed together: `tradingCharges.ts` (`src/lib/`) and `usStockUniverse.ts` (`src/data/`); the first is compared in `src/test/tradingCharges.test.ts`. They must not import Deno, npm URLs or the network.

## Run, build, test, deploy

```bash
npm install             # also applies the native patches
npm run dev             # http://localhost:8080
npx tsc -p tsconfig.app.json --noEmit   # types
npm test                # all tests
npm run lint            # has old findings; do not add new ones
npm run build           # website
npm run android:sync    # build and copy into the Android project
npm run ios:build       # same for iOS, on a Mac
```

The local app talks to the **live** backend. Use a test account.

| Part | How it goes live |
|---|---|
| Edge Functions, own project | `npx supabase functions deploy <name> --use-api --remote=oeizvgtxbhpjleqisiee` |
| Database, own project | `npx supabase db query --remote=oeizvgtxbhpjleqisiee -f <file>`, then `supabase migration repair --status applied <version>` |
| Lovable Cloud (functions and database) | Through the Lovable agent |
| Website | **Publish** in Lovable. It publishes Lovable's copy of the code, not this folder |
| Android | `npm run android:sync`, signed bundle in Android Studio, Play Console |
| iOS | Xcode or Xcode Cloud (`ci_scripts/ci_post_clone.sh`), App Store Connect |

Order for a change that touches several parts: **database, then functions, then app.** Installed apps are updated weeks later, so functions must keep serving the previous version.

There is no pipeline that runs tests on push. Run them yourself.

## Environment variables

Names and purposes only. Values live in `.env` (public client values), in the secrets of each backend and, for some, in the table `api_settings` (Admin → API Keys). **Secrets are not shared between the two backends:** a value set in one is missing in the other.

**App (built into the bundle, so never secret)**

| Name | Purpose |
|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | Main backend |
| `VITE_FNO_SUPABASE_URL`, `VITE_FNO_SUPABASE_PUBLISHABLE_KEY` | Project for F&O market data; today the same as the main one |
| `VITE_MARKET_API_BASE` | Optional proxy address |
| `VITE_IOS_TEST_ADS` | Test ads on iOS |
| `CAP_BUILD=1` | Build flag for native bundles |

**Backend secrets**

| Name | Purpose |
|---|---|
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Set by the platform |
| `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` | Google Play Developer API |
| `GOOGLE_PLAY_PUBSUB_AUDIENCE`, `GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT` | Check the sender of Google notifications |
| `GOOGLE_PLAY_WEBHOOK_TOKEN` | Older alternative to the two above |
| `RETRY_PENDING_PURCHASES_SECRET` | Manual run of the purchase retry |
| `APPLE_BUNDLE_ID`, `APPLE_ISSUER_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` | App Store Server API |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Website payments (`api_settings` or secret) |
| `RAZORPAY_PLAN_99`, `_299`, `_499`, each also with `_YEARLY` | Razorpay plan ids |
| `LOVABLE_API_KEY`, `AI_GATEWAY_BASE_URL` | AI |
| `RESEND_API_KEY`, `RESEND_FROM_ADDRESS`, `LOVABLE_SEND_URL` | Email |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Push |
| `FIRECRAWL_API_KEY`, `FIRECRAWL_API_KEY_1` | Logo search |
| `GSC_ACCESS_TOKEN`, `GSC_SITE_URL` | Search Console |
| `UPSTREAM_BASE`, `UPSTREAM_ORIGIN`, `UPSTREAM_APP_ID`, `UPSTREAM_DISABLED`, `UPSTREAM_FALLBACK_HOST`, `UPSTREAM_FALLBACK_APP_ID`, `UPSTREAM_SESSION_COOKIE`, `UPSTREAM_AUTH_BEARER`, `UPSTREAM_X_API_KEY`, `UPSTREAM_CHECKSUM_ID` | Indian market data provider (older names start with `GROWW_`) |
| `MONEYCONTROL_BASE`, `KOTAK_NEO_BASE`, `GROWW_SEARCH_BASE`, `GROWW_APP_ID`, `SYMBOL_LOGO_BASE`, `YAHOO_FINANCE_BASE`, `BINANCE_BASE` | Provider addresses |
| `FNO_MODE`, `FNO_STORELESS`, `FNO_PROXY_URL`, `FNO_PROXY_SECRET`, `FNO_PROXY_RIGHTS_EVIDENCE` | F&O data source |

## Conventions

**Code**
- TypeScript, named exports, small files. Comments say *why*, in plain words.
- Look for an existing helper first. The ones people miss: `planNames.ts` (plan labels), `aiErrors.ts`, `localDateTime.ts`, `currentUser.ts`, `coalesce.ts`, `tradeMarkets.ts`, `criticalRequests.ts`, `adminRequests.ts`, `deepLink.ts`, `_shared/edgeGuard.ts`, `_shared/featureFlags.ts`.
- Decisions about money or access go into a pure file (`*Policy.ts`) with a test.
- A new edge function needs an entry in [API_DOCUMENTATION.md](API_DOCUMENTATION.md); a new table one in [DATABASE.md](DATABASE.md).

**Texts**
- Plain English, short sentences, no internal words (`starter_plus`, `RPC`, `cron`).
- Observations only: bullish, bearish, neutral, watch. Never buy or sell as advice, never a promise.
- An error says what happened and what to do next.

**UI and UX**
- Use the tokens in `src/index.css`: `text-gain`, `text-loss`, `text-warning`, `primary`, `card`, `border`, `muted-foreground`. Light and dark are both supported; a pale colour such as `text-emerald-400` needs a darker light-theme partner.
- Smallest text 10px. Touch targets about 36px or more. Every icon button has an `aria-label`.
- Use `components/ui`, `ConfirmDialog` and the existing sheets; no `alert()`, `confirm()` or `prompt()`.
- Each list has four states: loading, empty, error with retry, data. A failed refresh keeps the old data. Never show 0 for "not loaded".
- Respect safe areas on phones; test at 375px and at 1280px.

## Security

- The public key ships in every app, so it proves nothing. Row level security protects tables, `authenticateRequest` protects functions.
- Scheduler jobs accept only the service role or `x-cron-secret` (`_shared/auth/cronGuard.ts`).
- Staff rights come from `user_roles` and `role_permissions` and are checked on the server; hiding a menu item is not protection.
- The server decides prices, purchases, credits, plans, rewards and achievements.
- Log no tokens, keys, email addresses or purchase tokens (`maskToken`).
- `send-transactional-email` and `process-email-queue` need `verify_jwt = true`.
- Links in AI answers and other outside text open outside the app. `ProxyNavigationGuardPlugin` (Android and iOS) must stay until Capacitor is 8.5.1 or newer.

## Business rules

**Plans**

| Shown | Database key | Credits a month | Monthly product | Yearly: website / stores |
|---|---|---|---|---|
| Free | `starter` | 0 | – | – |
| Basic | `starter_plus` | 20 | `algo_99` | `algo_99_yearly` / `base_yearly` |
| Pro | `trader` | 100 | `algo_299` | `algo_299_yearly` / `pro_yearly` |
| Elite | `pro` | 250 | `algo_499` | `algo_499_yearly` / `elite_yearly` |

`current_plan_id()` returns `basic`, `pro` and `elite`; its `pro` is not the database key `pro`. Credit packs: `credits_25`, `credits_60`, `credits_150`.

**Practice money**
- Everyone starts with ₹1 crore of virtual cash in one pool. All stored amounts are account rupees.
- Guests and free accounts trade on the device. Every paid plan, and any account that has ever traded in the cloud, trades in the cloud (`tradingLedger()`). If that cannot be checked, the trade stops; it never guesses.
- Short selling: always on the device. In the cloud only on the own project, where an intraday sale of more shares than you hold opens a short (25% margin, `pt_market_sell`). Opening one pays nothing out; closing it costs only the loss and the charges and frees the margin.
- Cash that can be spent is always balance minus reserved cash: on the server, and in the app through `freeCash()` (`src/lib/portfolioMath.ts`). The value and profit of a position come from `src/lib/positionValue.ts`, because a short gains when the price falls.
- On the own project F&O uses the same cash as stocks and crypto: `portfolio_balance` is the only place where cash is kept. `fno_paper_accounts` holds positions, margin and a version; the cash in its `state` is an old copy. Read and save it only through `_shared/options/accountStore.ts`. (Live once migration `20261224120000` is applied; until then each F&O change copies its cash over the shared cash. Lovable Cloud keeps F&O cash apart.)

**Credits**
- AI costs 1 to 3 credits, charged only after a usable answer. Spent in the order daily, monthly, bonus, bought.
- A watched ad gives 1 credit, at most 10 a day.

**Switches** (`feature_flags`): `*_kill` stops a feature when on, `*_enabled` when off. The server checks `ai_global_kill`, `algo_bot_enabled`, `explain_chart_enabled`, `paper_trading_kill`, `crypto_enabled` and `signup_enabled`.

## Pitfalls

- Plan key `pro` is Elite, `trader` is Pro.
- `purchases.amount` is the number of credits, not money.
- Most accounts have no row in `user_entitlements`. Read a plan through `effective_paid_plan()` or `current_plan_id()`, which fall back to `user_subscriptions`.
- `google_play_purchases` also holds website subscriptions (`razorpay:…` tokens).
- `src/index.css` and `admin.css` restyle some Tailwind colour classes; check both themes after a colour change.
- Importing `icons` from `lucide-react` pulls the whole library into the first load. Import icons by name; achievements use `src/lib/achievementIcons.ts`.
- `background` tabs and hidden panes pause timers and animations; measure in a visible window.
- `npm install` runs patches that are pinned to exact versions of Capacitor, AdMob and Apple sign-in. An upgrade needs new pins.
- `npm run android:sync` needs a POSIX shell. On Windows add `--script-shell="C:/Program Files/Git/bin/bash.exe"`, otherwise `CAP_BUILD=1` fails and the APK keeps the old web files.
- `supabase/config.toml` names the Lovable project. Always pass `--remote=<ref>` to the Supabase CLI.
- `bun.lock` points to a private Lovable registry. Change packages through Lovable, then run `npm install --package-lock-only`.
- Database functions in the repo can be older than the live ones.
- F&O contract terms expire: `fno_instrument_specs` has a review date per contract, shown as "Due for a check" in Admin → F&O.

## Known limits

- No staging backend, no automatic test run on push.
- The move from Lovable Cloud to the own project is not finished, see [Two backends](ARCHITECTURE.md#two-backends).
- Purchases can only be tested with store sandbox accounts and real devices.
- Limit, after-market, bracket and SIP orders are described as Pro features, but nothing enforces it.
- `rollout_percentage` and `target_roles` of feature flags and the flag `experimental_ui` have no effect. Admin marks the flag as not used.
- Indian market data comes from private endpoints of other companies. The right to use them has not been confirmed.
- Open points and next steps: [PROJECT_AUDIT_REPORT.md](PROJECT_AUDIT_REPORT.md#16-remaining-known-issues).

## Architecture decisions

Each line is a rule with its reason. Keep them true, or change the line together with the code.

### App shell, sign-in and account

- Same-account auth revalidation never re-enters boot loading; bounded, permission-independent, freshness-limited public detail/history caches preserve mounted UI without sharing private account state.
- Signed-in display currency comes only from the profile's account region, re-applied on cold start and resume (src/lib/accountCurrency.ts); market tabs and US instruments never change it, because page-scoped syncing let India accounts drift to $.
- Notification taps resolve through src/lib/deepLink.ts (accepts url or deep_link, normalizes old hash links); per-asset alerts link to the named stock/coin, because the inbox only read `url` and mover alerts linked to generic pages.
- Email sign-up goes through the request-signup function (server-created unverified account + own verify page, Resend delivery), never supabase.auth.signUp, because the default sender bypassed our email system.
- Onboarding fails closed (retry, never "completed" on error); paper-trade requires onboarding_completed because older builds skipped the wizard.
- Android Apple sign-in starts PKCE from the installed app (verifier stays on-device), returns via the allow-listed https bridge (/auth/callback?native=1), which forwards only the one-time code through an intent:// link for the app to exchange; tokens never travel in deep links and the custom scheme is never a redirectTo (not allow-listed, falls back to the website root).
- A failed load keeps the last data and offers a retry; it never empties a portfolio or lowers a plan.

### Screens and presentation

- Admin chrome and presentation are centralized in AdminLayout and its scoped stylesheet; shared Card exposes a data-slot for consistent surfaces without changing page queries, permissions or app-wide card styling.
- Stocks, Crypto and F&O view selectors share MarketViewTabs; asset stars reuse the existing stock membership flow and the existing device crypto-favorites key/event, so presentation stays consistent without a parallel watchlist.
- Stocks owns watchlist membership/cache/quote hydration outside tabs; Watchlist is presentation-only so Explore movers load independently.
- F&O root (/fno) is Explore only (discovery, device-local recents/watchlist, real chain/futures data); F&O tools live in the Tools tab and open the unchanged /fno?tab= screens, so Explore stays uncluttered and old deep links and trading logic keep working.
- Native splash auto-hide stays disabled; React releases the native shield only after its matching splash surface paints, preventing cold-start flashes.
- Android launch themes use the explicit brand splash drawable (never implicit launcher-icon fallback) and resolve the saved app theme before creation, so launch artwork and background follow the same theme as React.
- Chart display transforms retain source OHLC timestamps for indicators/drawings; Kagi uses shared-scale line anchors and an orthogonal primitive for repeated-time vertices, never synthetic timestamps or changes to replay/trading data.
- Admin pages use AdminPageHeader, AdminError, useAdminList, useConfirm and adminRequests.ts; adminRequests treats "0 rows changed" as a failure, because row level security hides a refused save.

### Practice trading and tools

- Paper-trade money moves (market buys/sells/closes, order fills, crypto orders, SIP sells, cash rewards, starting balance) go through the `paper-trade` function or narrow server RPCs that set prices themselves; the app never sends trade prices or writes balances/positions/trades, because client prices and direct writes allowed fake fills and negative cash.
- Custom-margin settings are entitlement/flag-gated server values; orders and positions snapshot settings, all equity/crypto fills share authoritative cash/loan accounting, and replay stays isolated to prevent mutable leverage or cross-ledger money moves.
- Tools reuse the existing backtest engine with explicit underlying-only F&O history; owned closed-trade projections drive journals, and shared lease-cached breadth counts only timestamped provider quotes to prevent fabricated prices or coverage.
- Achievements unlock only via server-verified claim_achievement (paid plans; free stay on device until upgrade); app never writes achievements/positions/watermarks.
- One rule picks the ledger (tradingLedger in src/lib/localDb/storeAdapter.ts): paid plans and accounts with cloud trades use the cloud, others the device; it throws when it cannot check, and server orders first call moveToCloudLedger, because guessing wrote paid trades to the device where they looked lost.
- Waiting orders end by _shared/market/orderLifetime.ts before price or market hours are looked at, and symbols resolve through _shared/market/symbols.ts (renamedSymbol, providerSymbol), because orders on a renamed share kept their cash locked for ever.
- App and backend share one exchange calendar (_shared/tradingCalendar.ts plus the trading_holidays table); do not add a second holiday list.

### F&O and replay

- Live F&O uses a read-only workspace and authenticated fno-live API over permission-gated provider adapters, normalized snapshots, bounded memory cache and service-only PostgreSQL storage with owner/lease commits; unapproved sources remain disabled, and snapshots never enter replay bars or trading accounting to prevent data mixing and request storms.
- Live F&O uses shared Black-Scholes, index VIX/stock realized volatility and DB contract specs; displays share the quote's server pricing instant, replay snapshots effective ticks. Fills retain server clocks and isolated version-checked accounting, never client prices or replay history.
- F&O provider outages return a typed unavailable state rather than HTTP server errors or empty successful quotes; auth, validation and internal failures retain error statuses so unavailable market data cannot trigger preview runtime errors or masquerade as live delivery.
- F&O refresh throttling preserves server limits but returns typed unavailable data; quote/options/futures share an account-scoped cooldown and honor retry windows, preventing rapid futures polling from turning expected limits into screen errors.
- F&O contract specs (lot size, strike step, expiry rule) and the Indian holiday calendar are DB-driven (fno_instrument_specs, trading_holidays) and applied to the shared options/calendar modules on both app and backend; built-in constants are fallbacks only, so exchange revisions are data edits, not releases.
- Intraday F&O fills share orderWorker between foreground and scheduler, use account-version CAS and atomic event outbox commits; the scheduler wakes on orders and stops after drain, while service-only tracked personal pushes retain per-device receipts to prevent retry duplicates. GTTs (gtt_orders, OCO by group_id) trigger in gtt-eval via an atomic active→triggered claim through the existing order path; AMOs park on fno_orders (is_amo/amo_status) and release via the amo-release cron; fills stream over supabase_realtime.
- Charts F&O mode mounts the same replay workspace and chart as the F&O routes, while stock/crypto mode remains separately mounted; this prevents live-market effects and divergent replay accounting. Replay glass styling is scoped and native blur-free to avoid candle-driven WebView repaints.
- Historical replay uses the shared pure engine and owner/day device storage only; online history/plan checks and read-only owned cloud imports initialize it, but trades/progress never upload. Live practice stays server-priced. Device actions win over delayed imports; missing candles/volume stay absent.
- Replay days store only real completed underlying candles (Yahoo path, prior-session IV); futures/option bars are derived at load by shared historical.ts with the live Black-Scholes module and current fno_instrument_specs, validated on both server and app, so replay lots/prices equal live practice. Synthetic samples appear only as labelled fallback; start resumes the user's session for that day; Replay is a tab of /fno sharing OptionChainTable, never a separate silo.
- An option buyer pays the premium and blocks no margin (_shared/options/ledger.ts), because the premium was once taken twice.
- An F&O commit adds its change to the shared cash and never writes a total, and reserved cash is always recalculated by pt_expected_lock, because copying the F&O cash undid stock trades and dropped the locks of waiting orders.
- After an F&O change the app reads the shared cash again once per account version (`syncSharedCash`), and a stock or crypto trade reloads the F&O account; F&O marks its own events with `market: 'fno'`, so the two never trigger each other in a loop.

### Payments and credits

- Google Play paid access and monthly refills derive only from Google-confirmed purchase expiry (verified_at + expires_at); unverified purchases stay pending and grant nothing, preventing stored dates from acting as proof of renewal.
- Google Play renewal revenue is recorded separately from token-level purchases, keyed by the full store-confirmed successful order ID; derive cycle dates only from prior Google expiry evidence, retain INR provider price and test flags, and never grant credits or rewrite original purchase dates for reporting.
- What a customer receives is decided by the store or by the Razorpay order that our server created (pure rules in _shared/payments/*Policy.ts), never by the product, amount or price that the app sends.
- Website payments are stored in billing_provider_events before they are processed, and checkout, webhook and reconciler use the same keys, so whichever comes first grants once.
- A refund ends access or takes back at most what the pack gave, never below zero (reverse_topup_purchase), and an old token of one store never ends a plan of another.
- Deleting an account cancels a website subscription first and stops if that fails, because the customer could no longer sign in to cancel.
- manage-credits adds credits only as an ad reward (1 credit, daily limit, minimum pause); every other grant happens on the server.

### AI

- AI model settings/admin share modelPolicy; MODEL_ reads reject overrides. Audit live schedules/config too: separately deployed news used news_config, bypassing this policy despite absent synced source.
- Journal AI reviews use server-derived owned trade facts and streamed structured gateway output with the shared model policy and post-success credits, keeping notes untrusted and recommendations excluded.
- An AI analysis belongs to the user who paid and is stored only after a charge; an app fallback is never stored or sold as an AI answer.

### Ads

- On Android the ad SDK stays off for ad-free accounts (persisted native flag plus initAdMob) and starts only for a rewarded ad they choose or when the plan ends; iOS always starts it natively because of the tracking prompt.
- App Open loads require a foreground, signed-in, enabled placement; failed loads back off until another eligible lifecycle request rather than retrying in the background, reducing unused native requests without changing consent or entitlement gates.
- App Open ads are gated natively by a persisted signed-in flag (default false) that JS sets only with a session and completed onboarding, because the native manager shows ads before JS boots.
- Banner eligibility subscribes to onboarding changes directly; native attachment must confirm shown=true, and failed attachments release their loaded token, so silent failures cannot masquerade as displayed ads or leak views.
- Banner lifecycle has no timed off-windows; full-screen ads and backgrounding hide or pause, never destroy banners. Eligible banners load once their anchor has width and is within about one screen of the visible area (native cards stay viewport-lazy), open their SDK-adaptive slot after loading, and show only after a non-zero layout commits, preventing gaps and flicker. Section banners use unique market/section placement IDs and mount only with available section data, preventing duplicate requests and ads above absent lists.
- Requests in src/lib/criticalRequests.ts (orders, payments, AI) block full-screen ads while they run; add new money functions there.

### Database access

- Privileged SECURITY DEFINER database functions (payments, entitlements, credits, bans, abuse signals, rate limits, cron/cleanup) revoke EXECUTE from PUBLIC/anon/authenticated and grant only service_role; RLS helper functions stay callable, because PostgREST exposes every public function to the anon key and these were callable by anyone.
- Money tables have no direct client writes; users may change only the daily counters in user_subscriptions.
- Feature switches are checked on the server (_shared/featureFlags.ts, limit order functions) and not only in the app, so an old app version obeys them too.

### Website

- Public website education stays on retained routes; offline editorial checks flag evidence gaps and similarity without certifying facts or authorship, so content repair cannot silently restore retired bulk pages or enter native bundles.

### Build and native projects

- Android sync must rebuild with the native build flag, and native boot must compile out the public SEO shell; otherwise web prerender output and website-only chunks can enter the install bundle.
- Android uses AGP 9 with a checksum-pinned Gradle 9.1 wrapper and root buildscript AGP alignment so Capacitor sync cannot restore an older effective plugin; retain release shrinking/signing and transitional builtInKotlin/newDsl opt-outs until installed plugins migrate, and require actual release/device validation before claiming compatibility or optimization improvements.
- Install/sync runs guarded AdMob/Apple optimized-default and version/hash-pinned Capacitor R8 patches. Capacitor retains third-party members and app non-private/annotated runtime surfaces; only audited unannotated private app internals may shrink/rename. Measure comparable releases and verify bridge identifiers before widening permissions; never rely on manual dependency edits.
- package-lock.json must stay in sync with package.json (regenerate with npm install --package-lock-only after bun dependency changes), because Xcode Cloud's ci_post_clone runs npm ci and a stale lock left every Capacitor plugin missing.
- The Xcode project stays ios/App/App.xcodeproj with target/scheme "App"; only the display name is "Algo Insight". Never rename/symlink it: @capacitor/cli and the Xcode Cloud workflow hardcode App.xcodeproj; renames broke cap sync and xcodebuild.
- ProxyNavigationGuardPlugin blocks the Capacitor proxy address in both native projects (GHSA-rvm3-566m-v7fv) until @capacitor/* is 8.5.1 or newer; the upgrade also needs new pins in scripts/patch-capacitor-r8.mjs.

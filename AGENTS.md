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
12. There are two live backends and no staging, see [Two backends](docs/ARCHITECTURE.md#two-backends). Say which one you mean before you change or measure anything. Do not write to production data, apply a migration or deploy a function without the owner's approval.
13. Never delete user data, and never edit purchase or credit records to make something look right.
14. Never fake a payment, a price, a candle or a test result. Missing data is shown as missing.
15. Several people and agents work in the same folder. Look at `git status` first and leave changes that are not yours alone.

## What the app is

Algo Insight teaches trading with virtual money. Beginners can practise Indian and US stocks, crypto and F&O (futures and options), replay past days candle by candle, test strategies on history and ask an AI to explain a chart. The problem it solves: most tools for Indian retail traders are paid, web-only, or put a beginner straight into real money.

It runs as a website (algoinsight.in), an Android app and an iOS app (`com.algo.insight`) from one React code base. It earns money with subscriptions, credit packs and ads. It is not a broker: no real order ever leaves the app, and texts never recommend a trade.

## Documents

Only this file, `CLAUDE.md` and [README.md](README.md) (setup and overview) stay in the root. All other documents are in [docs/](docs). **Find the line for your change, open the documents in it before you edit, and update them afterwards.**

| You edit | Open first |
|---|---|
| Anything in `src/` | [src/AGENTS.md](src/AGENTS.md) |
| Anything in `supabase/functions/` | [supabase/functions/AGENTS.md](supabase/functions/AGENTS.md), then the function in [docs/API_DOCUMENTATION.md](docs/API_DOCUMENTATION.md) |
| A table, database function, job or migration | [docs/DATABASE.md](docs/DATABASE.md), [docs/05-migration-runbook.md](docs/05-migration-runbook.md); health checks: [docs/04-database-operations.md](docs/04-database-operations.md) |
| Folders, modules, start, routes, how the parts talk to each other | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Which backend something runs on, moving away from Lovable | [Two backends](docs/ARCHITECTURE.md#two-backends), [docs/16-lovable-independence.md](docs/16-lovable-independence.md) |
| Stock and crypto trading: buy, sell, short, SIP, limit orders, cash | [Practice trading](docs/ARCHITECTURE.md#practice-trading), [docs/07-trading-domain.md](docs/07-trading-domain.md) |
| F&O prices, option chain, trading hours, orders, GTT, after-market, expiry | [F&O and replay](docs/ARCHITECTURE.md#fo-and-replay), [docs/33-fno-intraday-orders.md](docs/33-fno-intraday-orders.md), [docs/34-stock-fno-tiers.md](docs/34-stock-fno-tiers.md) |
| F&O data source and ingestion | [docs/31-fno-ingestion.md](docs/31-fno-ingestion.md), [src/lib/DATA_SOURCES.md](src/lib/DATA_SOURCES.md) |
| Replay | [docs/36-replay-historical-data.md](docs/36-replay-historical-data.md), [docs/REPLAY_FNO_ARCHITECTURE.md](docs/REPLAY_FNO_ARCHITECTURE.md) |
| Charts, stock detail, prices, loading and retries | [How the app talks to the backend](docs/ARCHITECTURE.md#how-the-app-talks-to-the-backend), [docs/22-detail-timeframes.md](docs/22-detail-timeframes.md), [docs/21-resume-detail-performance.md](docs/21-resume-detail-performance.md) |
| Tools page (option chain, heatmap, breadth, journal, backtest) | [docs/35-tools-hub.md](docs/35-tools-hub.md) |
| Payments, plans, credits, refunds | [docs/PAYMENT_DOCUMENTATION.md](docs/PAYMENT_DOCUMENTATION.md), [Business rules](#business-rules); what was checked: [docs/PAYMENT_AUDIT.md](docs/PAYMENT_AUDIT.md) |
| Sign-in, onboarding, account deletion | [Sign-in](docs/ARCHITECTURE.md#sign-in), [docs/08-auth-payments-subscriptions.md](docs/08-auth-payments-subscriptions.md) |
| Push, inbox, email, price alerts | [docs/10-notifications.md](docs/10-notifications.md) |
| AI answers, models, credits per answer | [AI](docs/ARCHITECTURE.md#ai), [docs/09-market-data-ai.md](docs/09-market-data-ai.md), [docs/24-writing-quality.md](docs/24-writing-quality.md) |
| Admin pages | [docs/ADMIN_AUDIT.md](docs/ADMIN_AUDIT.md) |
| Ads | [Ads](#ads), [docs/42-ad-bidding.md](docs/42-ad-bidding.md), [docs/28-ad-requests-notification-spacing.md](docs/28-ad-requests-notification-spacing.md) |
| Android: build size, R8, splash, plugins | [Build and native projects](#build-and-native-projects), [android/OPTIMIZATION.md](android/OPTIMIZATION.md), [docs/19-android-dex-optimization.md](docs/19-android-dex-optimization.md) |
| iOS: release, privacy, links | [docs/ios-pre-submission-checklist.md](docs/ios-pre-submission-checklist.md), [docs/40-ios-privacy.md](docs/40-ios-privacy.md), [docs/ios-universal-links.md](docs/ios-universal-links.md) |
| Public website and its texts | [docs/25-website-refinement.md](docs/25-website-refinement.md), [docs/27-adsense-content-audit.md](docs/27-adsense-content-audit.md) |
| Row level security, rights, secrets | [Security](#security), [docs/11-security-audit.md](docs/11-security-audit.md) |
| Release, deployment, backup | [Run, build, test, deploy](#run-build-test-deploy), [docs/14-deployment-operations.md](docs/14-deployment-operations.md), [docs/15-backup-disaster-recovery.md](docs/15-backup-disaster-recovery.md) |
| Tests | [docs/13-testing-quality.md](docs/13-testing-quality.md) |
| You want to know what is still open | [docs/PROJECT_AUDIT_REPORT.md](docs/PROJECT_AUDIT_REPORT.md), [Known limits](#known-limits) |

The numbered files and the plans in `docs/` were written earlier. Where they differ from this file or from the files with names in capitals (`ARCHITECTURE.md`, `DATABASE.md` and so on), those are right.

## Architecture in short

```text
Web, Android, iOS (one React app)
   │  supabase-js: tables with row level security, a few database functions
   │  functions.invoke: everything that costs money or needs a trusted price
   ▼
Supabase: Auth · Postgres · 88 Edge Functions · pg_cron · Storage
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

Details and diagrams: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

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
| `supabase/migrations/`, `drizzle/migrations/` | Database history, see [docs/DATABASE.md](docs/DATABASE.md#migrations) |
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
| `MONEYCONTROL_BASE`, `KOTAK_NEO_BASE`, `UPSTOX_SEARCH_BASE`, `GROWW_SEARCH_BASE`, `GROWW_APP_ID`, `SYMBOL_LOGO_BASE`, `YAHOO_FINANCE_BASE`, `BINANCE_BASE` | Provider addresses |
| `FNO_MODE`, `FNO_STORELESS`, `FNO_PROXY_URL`, `FNO_PROXY_SECRET`, `FNO_PROXY_RIGHTS_EVIDENCE` | F&O data source |

## Conventions

**Code**
- TypeScript, named exports, small files. Comments say *why*, in plain words.
- Look for an existing helper first. The ones people miss: `planNames.ts` (plan labels), `aiErrors.ts`, `localDateTime.ts`, `currentUser.ts`, `coalesce.ts`, `tradeMarkets.ts`, `criticalRequests.ts`, `adminRequests.ts`, `deepLink.ts`, `_shared/edgeGuard.ts`, `_shared/featureFlags.ts`.
- Decisions about money or access go into a pure file (`*Policy.ts`) with a test.
- A new edge function needs an entry in [docs/API_DOCUMENTATION.md](docs/API_DOCUMENTATION.md); a new table one in [docs/DATABASE.md](docs/DATABASE.md).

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

What each plan includes is written once, in `src/lib/planFeatures.ts`, with the place that enforces it; `src/test/planFeatures.test.ts` compares the numbers. Basic includes limit orders, 10 SIPs and GTT. **The 12× faster live prices belong to Pro and Elite only.**

| | Free | Basic | Pro | Elite | Enforced by |
|---|---|---|---|---|---|
| Limit orders, GTT | yes | yes | yes | yes | open to all, no plan check |
| SIPs | 5 | 10 | unlimited | unlimited | `enforce_sip_plan_limit` |
| AI credits a month | 0 | 20 | 100 | 250 | `ensure_credit_balance` |
| Trades in the cloud | after the first server order | yes | yes | yes | `tradingLedger()`, `can_cloud_sync` |
| Fast live prices, replay above normal speed | – | – | yes | yes | `user-cadence-policy`, `replayCapabilities()` |
| Custom margin, AI journal review, no ads | – | – | yes | yes | server functions, `adService` |
| Symbols in a watchlist (stocks, crypto, F&O each) | 5 | 50 | 50 | 50 | the app, `watchlistPolicy.ts` |
| Several watchlists, saved baskets | – | – | yes | yes | the app, `watchlistPolicy.ts`, `fno/basketPolicy.ts` |
| Own symbols in the ticker tape | – | – | 12 | 12 | the app, `tickerTape.ts` |
| After-market and bracket orders | described as Pro, not enforced | | yes | yes | nothing, see Known limits |

**Practice money**
- Everyone starts with ₹1 crore of virtual cash in one pool. All stored amounts are account rupees.
- Guests and free accounts trade on the device. Every paid plan, and any account that has ever traded in the cloud, trades in the cloud (`tradingLedger()`). If that cannot be checked, the trade stops; it never guesses.
- Short selling: always on the device. In the cloud only on the own project, where an intraday sale of more shares than you hold opens a short (25% margin, `pt_market_sell`). Opening one pays nothing out; closing it costs only the loss and the charges and frees the margin.
- Cash that can be spent is always balance minus reserved cash: on the server, and in the app through `freeCash()` (`src/lib/portfolioMath.ts`). The value and profit of a position come from `src/lib/positionValue.ts`, because a short gains when the price falls.
- On the own project F&O uses the same cash as stocks and crypto: `portfolio_balance` is the only place where cash is kept. `fno_paper_accounts` holds positions, margin and a version; the cash in its `state` is an old copy. Read and save it only through `_shared/options/accountStore.ts`. (Live since 24 December 2026, migration `20261224121000`. Lovable Cloud keeps F&O cash apart.)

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
- A function that a job calls needs `verify_jwt = false` in `supabase/config.toml` and `rejectUntrustedJobCaller()` in its code. Without the entry the gateway answers 401 before the function runs.
- `npm run android:sync` needs a POSIX shell. On Windows add `--script-shell="C:/Program Files/Git/bin/bash.exe"`, otherwise `CAP_BUILD=1` fails and the APK keeps the old web files.
- `supabase/config.toml` names the Lovable project. Always pass `--remote=<ref>` to the Supabase CLI.
- `bun.lock` points to a private Lovable registry. Change packages through Lovable, then run `npm install --package-lock-only`.
- Database functions in the repo can be older than the live ones.
- F&O contract terms expire: `fno_instrument_specs` has a review date per contract, shown as "Due for a check" in Admin → F&O.

## Known limits

- No staging backend, no automatic test run on push.
- The move from Lovable Cloud to the own project is not finished, see [Two backends](docs/ARCHITECTURE.md#two-backends).
- Purchases can only be tested with store sandbox accounts and real devices.
- After-market and bracket orders are described as Pro features, but nothing enforces it. Whether Basic gets them, or Free loses limit and GTT orders, is the owner's decision.
- Lovable Cloud does not have the migrations `20261224160000` to `20261224180000` and their functions yet; the own project does since 24 December 2026. On Lovable Cloud, price alerts and crypto limit orders still work only while the app is open. `20261224190000` (movers) is not applied anywhere.
- The time limit for price requests, the last trade after the close and the new F&O closing times (migration `20261225100000`) are live on the own project since 25 December 2026. Lovable Cloud still runs the older functions.
- On the own project `fno-settle-expiries` and `notify-plan-expiry` have jobs, but the gateway refuses them: both functions have `verify_jwt` on and a job sends only `x-cron-secret`. They need `verify_jwt = false` like the other jobs, which the owner has to approve. Installed apps get price alerts on the server only with the next app release.
- On the own project the secrets for Google Play, App Store, Razorpay, Firebase and Resend are not set, and Apple sign-in has no OAuth secret (needed for Android and web, not for iOS). The app checks this before it opens Apple's page.
- `rollout_percentage` and `target_roles` of feature flags and the flag `experimental_ui` have no effect. Admin marks the flag as not used.
- Indian market data comes from private endpoints of other companies. The right to use them has not been confirmed.
- Open points and next steps: [docs/PROJECT_AUDIT_REPORT.md](docs/PROJECT_AUDIT_REPORT.md#16-remaining-known-issues).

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
- Every read has a time limit (`lib/requestLimits.ts`, applied by the fetch interceptor), and charts and stock pages try again by themselves (`useAutoRetry`), because one dead connection kept a chart empty until the app was restarted. Orders, payments and AI answers have no limit: the app must not give up on something the server may still carry out.
- A price never waits for the database: who is calling and how often is asked with a limit of 2 seconds (`priceLookups`, `priceRateLimit` in `_shared/edgeGuard.ts`), because on 24 December 2026 a busy database held up every chart for over a minute.

### Screens and presentation

- Admin chrome and presentation are centralized in AdminLayout and its scoped stylesheet; shared Card exposes a data-slot for consistent surfaces without changing page queries, permissions or app-wide card styling.
- Stocks, Crypto and F&O view selectors share MarketViewTabs, and every star button goes through useWatchlist (hooks/useWatchlist.ts), so all three markets have the same limits and lists.
- Stocks owns watchlist membership/cache/quote hydration outside tabs; Watchlist is presentation-only so Explore movers load independently.
- The first watchlist of a market stays where it was (stocks in user_watchlist, crypto and F&O on the device, guests on the device); the extra lists of Pro and Elite live in lib/watchlists.ts and are copied to the account by chartUiPrefsSync. A limit only stops adding: longer lists, and lists of an ended plan, are kept.
- The ticker tape keeps its settings on the device (lib/tickerTape.ts) and runs at a fixed number of pixels a second, because a fixed time for one pass made a longer strip run faster. Own symbols (Pro and Elite, 12) are neither shown nor asked for without the plan, and stay saved for the next one. useIndexQuotes brings indices and metals, the shared live store everything else.
- While a market is closed, Explore of Stocks and F&O shows MarketClosedCard (lib/closedMarket.ts): countdown, whether MCX is open, and Replay. All times come from the shared calendar.
- F&O root (/fno) is Explore only (discovery, device-local recents/watchlist, real chain/futures data); F&O tools live in the Tools tab and open the unchanged /fno?tab= screens, so Explore stays uncluttered and old deep links and trading logic keep working.
- Native splash auto-hide stays disabled; React releases the native shield only after its matching splash surface paints, preventing cold-start flashes.
- Android launch themes use the explicit brand splash drawable (never implicit launcher-icon fallback) and resolve the saved app theme before creation, so launch artwork and background follow the same theme as React.
- Chart display transforms retain source OHLC timestamps for indicators/drawings; Kagi uses shared-scale line anchors and an orthogonal primitive for repeated-time vertices, never synthetic timestamps or changes to replay/trading data.
- Admin pages use AdminPageHeader, AdminError, useAdminList, useConfirm and adminRequests.ts; adminRequests treats "0 rows changed" as a failure, because row level security hides a refused save.

- Settings show the copy on the device at once and take the server's when it arrives (lib/deviceCache.ts); prices, rights and cash never come from such a copy. Defaults on screen before the server had answered looked like lost settings.
- How a chart looks is one store for all charts (lib/chartSettings.ts), synced by chartUiPrefsSync. It changes only the display, never candles, replay or fills. The sync saves each entry on its own on top of the account's copy, because it also carries watchlists and baskets that an older app does not know.
- One listener gives haptic feedback for every control that changes a selection (lib/tapFeedback.ts) and one function decides how a screen comes in (lib/pageMotion.ts), so screens need no code of their own. Between tabs there is no animation, and nothing waits for one.
- A dialog, sheet or menu lies above the bottom navigation (z 150): dialogs and sheets at 200, confirmations at 240, menus and tooltips at 10060, set in components/ui, because the bar used to stay on top of every dialog.
- The first screen loads only itself. What it does not need goes through lazyWithRetry and AfterStart, and the device database loads with the first read (lib/localDb/deviceRepo.ts). The splash waits at most 0.9 seconds for prices. Check the size of the entry chunk after adding an import to App.tsx, main.tsx, a context or a store.

### Practice trading and tools

- Paper-trade money moves (market buys/sells/closes, order fills, crypto orders, SIP sells, cash rewards, starting balance) go through the `paper-trade` function or narrow server RPCs that set prices themselves; the app never sends trade prices or writes balances/positions/trades, because client prices and direct writes allowed fake fills and negative cash.
- Custom-margin settings are entitlement/flag-gated server values; orders and positions snapshot settings, all equity/crypto fills share authoritative cash/loan accounting, and replay stays isolated to prevent mutable leverage or cross-ledger money moves.
- Custom margin keeps Indian and US shares apart (own leverage and interest; pledge charges only in India), and saving one market sends only its own values, because one save used to change all the others.
- Tools reuse the existing backtest engine with explicit underlying-only F&O history; owned closed-trade projections drive journals, and shared lease-cached breadth counts only timestamped provider quotes to prevent fabricated prices or coverage.
- Achievements unlock only via server-verified claim_achievement (paid plans; free stay on device until upgrade); app never writes achievements/positions/watermarks.
- One rule picks the ledger (tradingLedger in src/lib/localDb/storeAdapter.ts): paid plans and accounts with cloud trades use the cloud, others the device; it throws when it cannot check, and server orders first call moveToCloudLedger, because guessing wrote paid trades to the device where they looked lost.
- Waiting orders end by _shared/market/orderLifetime.ts before price or market hours are looked at, and symbols resolve through _shared/market/symbols.ts (renamedSymbol, providerSymbol), because orders on a renamed share kept their cash locked for ever.
- App and backend share one exchange calendar (_shared/tradingCalendar.ts plus the trading_holidays table); do not add a second holiday list.

### F&O and replay

- Live F&O uses a read-only workspace and authenticated fno-live API over permission-gated provider adapters, normalized snapshots, bounded memory cache and service-only PostgreSQL storage with owner/lease commits; unapproved sources remain disabled, and snapshots never enter replay bars or trading accounting to prevent data mixing and request storms.
- Live F&O shows and fills at exchange prices only: chain, futures, chart, positions, order sheets and fills read the same contract source (`withExchangePrices`, `lib/fno/contractPrices.ts`). A contract without a price shows a dash and takes no order; only the order sheet and held positions fall back to a calculated value after 6 seconds, marked as an estimate. Black-Scholes is for Greeks, margin, AI facts and replay, because calculated premiums were off by several rupees and looked like quotes.
- After the close the source sends the exchange's closing average instead of the last trade; `_shared/fno/lastTrades.ts` puts the last trade back (close of the last one-minute candle), because NSE's own pages and every chart show the last trade. Other apps switch to the average some hours later, so their price then differs from ours.
- Opening and closing times are in one place, `sessionOpenMs()` and `sessionCloseMs()` in `_shared/options/instruments.ts`: NSE and BSE derivatives 15:45 IST since 7 December 2026 (index contracts 15:30 on their expiry day), MCX 23:30 in US summer time and 23:55 in winter. Never write a closing time anywhere else.
- F&O search lists only contracts that the exchange lists: the search service (`market-data`, action `search`) and the live chain name them with their contract code (lib/fno/contractSearch.ts). There is one search for Explore, chart, option chain and baskets (FnoSearch, FnoSearchSheet). It asks four sources in order: two Groww searches and Upstox on the server (_shared/stocksData/searchHits.ts), then in the app the exchange lists behind the option chain and futures. Never build contracts from a strike step or an expiry rule: that offered contracts nobody can trade, and the step in the live quote is wrong for indices.
- A basket is only a list of orders; BasketSheet sends them one by one through the normal order functions. The quick basket gives up each leg as it is placed; a saved basket (lib/fno/savedBaskets.ts) keeps its legs and remembers what was placed until it is closed, so a second swipe never places an order twice.
- A price that a screen already shows is used by the next screen until its own answer is there (`knownPrices` in `lib/fno/contractPrices.ts`, `askFirstPrices` in `lib/liveMarketBootstrap.ts`), because an order sheet waited three seconds for a price on screen, and a quiet coin had none until its next trade.
- F&O starts loading behind the splash (`lib/fno/warmup.ts`), under the query keys of the screen itself; the nearest expiry is remembered on the device so that chain and quote are asked for together.
- F&O provider outages return a typed unavailable state rather than HTTP server errors or empty successful quotes; auth, validation and internal failures retain error statuses so unavailable market data cannot trigger preview runtime errors or masquerade as live delivery.
- F&O refresh throttling preserves server limits but returns typed unavailable data; quote/options/futures share an account-scoped cooldown and honor retry windows, preventing rapid futures polling from turning expected limits into screen errors.
- F&O contract specs (lot size, strike step, expiry rule) and the Indian holiday calendar are DB-driven (fno_instrument_specs, trading_holidays) and applied to the shared options/calendar modules on both app and backend; built-in constants are fallbacks only, so exchange revisions are data edits, not releases.
- Intraday F&O fills share orderWorker between foreground and scheduler, use account-version CAS and atomic event outbox commits; the scheduler wakes on orders and stops after drain, while service-only tracked personal pushes retain per-device receipts to prevent retry duplicates. GTTs (gtt_orders, OCO by group_id) trigger in gtt-eval via an atomic active→triggered claim through the existing order path; AMOs park on fno_orders (is_amo/amo_status) and release via the amo-release cron; fills stream over supabase_realtime.
- Charts F&O mode mounts the same replay workspace and chart as the F&O routes, while stock/crypto mode remains separately mounted; this prevents live-market effects and divergent replay accounting. Replay glass styling is scoped and native blur-free to avoid candle-driven WebView repaints.
- Historical replay uses the shared pure engine and owner/day device storage only; online history/plan checks and read-only owned cloud imports initialize it, but trades/progress never upload. Live practice stays server-priced. Device actions win over delayed imports; missing candles/volume stay absent.
- Replay limit orders, stop-loss and target are actions in the same list as fills, and `rebuildReplayLedger` works out from the candles what they did. Nothing is stored about a fill, so going back and forward always gives the same account. A candle that reaches both levels counts as the stop-loss, because its order is not known.
- Replay days store only real completed underlying candles (Yahoo path, prior-session IV); futures/option bars are derived at load by shared historical.ts with the live Black-Scholes module and current fno_instrument_specs, validated on both server and app, so replay lots/prices equal live practice. Synthetic samples appear only as labelled fallback; start resumes the user's session for that day; Replay is a tab of /fno sharing OptionChainTable, never a separate silo.
- An F&O order first closes what you hold on the other side of the same contract, oldest first, and only the rest opens a position (executeFnoOrder in _shared/options/ledger.ts, used by market, limit, GTT and after-market fills). It is one version-checked commit, and orders that protected the closed lots end with it, because buying and selling the same contract used to leave two open positions.
- Commodity contracts follow MCX hours and NSE/BSE contracts their own (isMarketOpenFor(inst, now)), because one shared clock left stop-losses on gold unchecked in the evening.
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

### Notifications

- _shared/notifications/policy.ts says for every message which switch turns it off, which Android channel it uses and whether the daily limit counts. Orders, alerts and account messages never count against the limit, and account messages have no switch.
- The server sends the push for whatever the server does (fills, SIPs, alerts, plan); the app never sends one to itself. An open app shows an event once (lib/notificationEcho.ts), because users got the same fill two or three times.
- Price alerts are rows in price_alerts, checked by watch-prices each minute while there is something to watch; guests keep theirs on the device and are told that the app must be open.
- A setting is shown only when a job on that backend sends such messages (flag market_notices_enabled).

### Ads

- Google, Meta and Unity bid for every ad inside AdMob and the highest bid wins; the app never picks a network. Adapter versions must fit the pinned Google SDK on each platform (docs/42-ad-bidding.md), because a newer one raises that SDK on Android and breaks package resolution on iOS.
- On Android the ad SDK stays off for ad-free accounts (persisted native flag plus initAdMob) and starts only for a rewarded ad they choose or when the plan ends; iOS always starts it natively because of the tracking prompt.
- App Open loads require a foreground, signed-in, enabled placement; failed loads back off until another eligible lifecycle request rather than retrying in the background, reducing unused native requests without changing consent or entitlement gates.
- App Open ads are gated natively by a persisted signed-in flag (default false) that JS sets only with a session and completed onboarding, because the native manager shows ads before JS boots.
- The start-up chance of App Open is used up only when an ad has arrived, and an ad may load (never show) with the last known settings while the WebView starts, because 401 ads were loaded and 11 shown in a week.
- A loaded banner or native ad that nobody saw goes to the next slot (BannerAdManager, NativeAdManager on Android) instead of being destroyed. Compare the show rate per ad unit in AdMob before making ads more frequent.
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

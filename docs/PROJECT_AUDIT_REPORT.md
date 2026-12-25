# Project audit report — December 2026

Complete audit of Algo Insight: code, documents, admin panel, payments, bugs, interface, security, speed and tests.

> **Status:** live on the **own Supabase project** since 24 December 2026: the six `20261223*` migrations and all 87 functions. **Not** live: the website, the Lovable Cloud backend and the store apps. No real or sandbox purchase was made. What to do next: [release order](#release-order).

**Contents:** [1 Summary](#1-executive-summary) · [2 Original architecture](#2-original-architecture) · [3 Cleaned files](#3-files-and-modules-cleaned) · [4 Duplicate keys](#4-duplicate-keys-removed) · [5 Dead code](#5-dead-code-removed) · [6 Structure](#6-structural-improvements) · [7 Documents](#7-documentation) · [8 Admin](#8-admin-panel) · [9 Payments](#9-payments) · [10 Bugs](#10-bugs-found-and-fixed) · [11 Interface](#11-interface) · [12 Security](#12-security) · [13 Speed](#13-speed) · [14 Tests](#14-tests-and-results) · [15 Build](#15-build-status) · [16 Open](#16-remaining-known-issues) · [17 Next](#17-recommended-next-steps) · [Release order](#release-order) · [Main files](#main-changed-files)

## 1. Executive summary

The base is solid: one code base for three platforms, prices set by the server, row level security on every table. The problems were at the edges, where money, access and old data meet.

| Area | Most important result |
|---|---|
| Payments | The app could influence what a purchase was worth; refunds and lost purchases were handled only in part. Now the store or our own order decides, for all three stores |
| Practice trading | Orders on renamed shares never ended and kept cash locked; paid users' trades could land on the device. Fixed |
| Admin | 22 pages reviewed; credit search never found anybody, only the first broadcast was ever pushed, ad settings were overwritten by staff devices. Fixed |
| Security | Direct writes to money tables closed, server functions locked, a critical gap of the app framework blocked |
| Speed | First load of the app about 28% smaller |
| Tests | 398 passing and 22 failing before; 653 passing and 0 failing now |
| Documents | Nine documents at the root, all written from the code |

**Not proven yet:** a real or sandbox purchase in any store, the iOS build, and orders and AI answers of a signed-in user on the new functions. Checked on the live project: every function starts, functions for users, staff and jobs refuse strangers, prices arrive, and all tables and database functions that the app calls exist and are allowed.

## 2. Original architecture

One React app for web, Android and iOS (Capacitor), Supabase with 87 Edge Functions and about 125 tables, and a small Cloudflare proxy. Guests and free accounts trade on the device, paid plans in the cloud. This architecture is **kept**; nothing was rewritten. Description: [ARCHITECTURE.md](ARCHITECTURE.md).

**Correction of 24 December 2026:** the audit first took Lovable Cloud for the only live backend. The current app builds use an own Supabase project instead; Lovable Cloud still serves the published website and older apps. The code findings are the same for both. Statements marked "live" in the topic files were checked on Lovable Cloud unless they name the own project. Details: [Two backends](ARCHITECTURE.md#two-backends).

Weak points at the start: rules about money spread over functions, screens and SQL; several copies of the same rule (symbol names, holidays, plan names, staff checks); 22 failing tests; documents that described older states; no staging system.

## 3. Files and modules cleaned

- 32 source files without any reference removed: 26 components and pages (for example `StrategyBuilderPage`, `CryptoTradePanel`, `DiscoveryFeed`), `App.css` (nothing loaded it), `AdModeSettings` and four helpers.
- 8 shared backend files that nothing imported, among them a second AI client and a second Google Play module.
- `docs.zip` (an older copy of `docs/`) and `.tmp-assets/V.svg` (a copy of an existing logo).
- All of them can be restored from git.

**Kept on purpose:** the base components in `components/ui`, images named in the Lovable design file, `ReplaySettingsSheet.tsx` and other files with unfinished edits of the owner, and functions that older app versions may still call (`compare-charts`).

## 4. Duplicate keys removed

| What | Removed | Kept |
|---|---|---|
| Translations | 351 unused entries in 13 languages | Entries in use |
| Function settings | `groww-stocks` in `config.toml` (function does not exist) | – |
| Secret | `BILLING_EVENTS_WORKER_SECRET` | The scheduler check |
| Admin key list | About half of the entries, which no code read | Keys in use |
| Symbol names | 5 copies of the rename list | `_shared/market/symbols.ts` |
| Holidays | A second calendar in the app | `_shared/tradingCalendar.ts` |

No database column or table was removed. `paper_trades.realized_pnl` is empty in every row and stays, documented as unused.

## 5. Dead code removed

About 98 exports and helpers without callers and 134 unused imports. A learning module for candle patterns read the storage on every pattern and always answered 1; it is gone. Each removal was checked for text references, dynamic imports and tests, and followed by type check, tests and build.

## 6. Structural improvements

| New place | Replaces |
|---|---|
| `_shared/payments/*Policy.ts` | Payment decisions spread over functions; now pure and tested |
| `_shared/auth/adminCaller.ts` | Own staff check in each admin function |
| `_shared/accountDeletion.ts` | Two incomplete deletion routines |
| `_shared/featureFlags.ts` | Switches that only the app respected |
| `_shared/market/orderLifetime.ts` | Several rules for when an order ends |
| `src/lib/localDb/storeAdapter.ts` | Own guess per screen where a trade belongs |
| `src/lib/adminRequests.ts`, `components/admin/AdminPage.tsx`, `useConfirm`, `useAdminList` | Own error, loading and confirmation code per admin page |
| `src/lib/aiErrors.ts` | Different texts for the same AI error |

## 7. Documentation

| File | State |
|---|---|
| [AGENTS.md](../AGENTS.md), [CLAUDE.md](../CLAUDE.md) | Rewritten; includes "Critical rules for future AI agents". All 43 older decisions kept, 16 added |
| [README.md](../README.md) | Extended |
| [ARCHITECTURE.md](ARCHITECTURE.md), [API_DOCUMENTATION.md](API_DOCUMENTATION.md), [DATABASE.md](DATABASE.md), [PAYMENT_DOCUMENTATION.md](PAYMENT_DOCUMENTATION.md) | New |
| [ADMIN_AUDIT.md](ADMIN_AUDIT.md), [PAYMENT_AUDIT.md](PAYMENT_AUDIT.md), this report | New |
| [src/AGENTS.md](../src/AGENTS.md), [supabase/functions/AGENTS.md](../supabase/functions/AGENTS.md) | Extended, no rule removed |
| `docs/` | 18 older files corrected or marked as history |

## 8. Admin panel

All 22 pages were checked and changed. Page by page: [ADMIN_AUDIT.md](ADMIN_AUDIT.md). The most important findings:

- **Credits:** the search never returned a result.
- **Broadcasts:** every push after the first one was skipped without a message.
- **Ads:** each staff device overwrote the settings of all users.
- **Statistics:** revenue was calculated from the number of credits.
- **App updates:** each edit moved the start time by 5½ hours.
- **API keys:** all secrets were sent to the browser at once.
- **Password reset:** the page said "email sent", but no email was sent.

## 9. Payments

Details, issue list and test matrix: [PAYMENT_AUDIT.md](PAYMENT_AUDIT.md).

- **All stores:** the server asks the store what was bought; the amount and product sent by the app are ignored. Each payment grants once, whoever reports it first. Refunds end access or take back the pack.
- **Google Play:** wrong account, pending, refunded and upgraded purchases are handled; notifications must be signed by Google; an hourly check covers missed messages.
- **App Store:** family sharing and other users' purchases are refused, refunds work, an hourly check is new.
- **Website:** payments are recovered when the browser is closed; plans can be cancelled in the app; checkout, webhook and hourly check share one key.
- **Between stores:** an old event of one store no longer ends a plan of another.

## 10. Bugs found and fixed

| Area | Bug | Effect |
|---|---|---|
| Orders | The order job looked at the price before the end date | Orders on a renamed share never ended, their cash stayed locked, thousands of error entries |
| Orders | The server was refused when it ended an order | No order was ever ended by the server |
| Orders | Market orders after hours waited at the last price | "Will execute when market opens" never happened |
| Shares | A renamed share was known only to the app | Holdings could not be priced or sold |
| Ledger | A failed plan check sent trades to the device | Trades of paid users looked lost |
| Ledger | Basic had no cloud ledger | Trades missing on a second device |
| Prices | A daily job stored dollar prices as rupees | US holdings showed a wrong value |
| F&O | An option buyer paid the premium and had it blocked as margin | Too little free cash |
| Profit | Functions read an empty column | Profit milestones never came |
| Notices | The starting cash counted as success | New users got five "milestones" in the first night |
| Achievements | Short Indian symbols counted as US shares | Wrong achievements |
| AI | A replacement answer could be stored as an AI answer | Users saw rules as "AI" |
| Accounts | Deleting an account kept the website subscription running | Further charges after deletion |
| App | Failed loads replaced data with empty values | Empty portfolio, plan shown as Free |
| Ads | The protection during payments and orders was never switched on | A full-screen ad could cover a payment |
| Hooks | Six React hooks were called conditionally | Risk of crashes |

## 11. Interface

- **Readable:** weak colours of the light theme corrected; 347 texts raised to at least 10px.
- **Accessible:** more than 118 icon buttons got a name; hidden headings for screen readers.
- **Honest:** a dash instead of 0 when there is nothing to show; bonus credits are visible; clear texts for AI errors and paused features.
- **Admin:** one header, one error box, one confirmation dialog on all pages.
- **Checked in the browser:** 22 admin pages at 1280px, light and dark; 43 app screens at 375px, light, also with failing requests, and at 1280px dark.
- Colours, logo and layout of the brand are unchanged.

## 12. Security

| Topic | Change |
|---|---|
| Money tables | Only the server writes them |
| Database functions | Internal functions can no longer be called from outside |
| Credits | The app can report a watched ad only; amount and pace are limited by the server |
| App framework | Workaround for [GHSA-rvm3-566m-v7fv](https://github.com/advisories/GHSA-rvm3-566m-v7fv) in both native apps; links in AI answers open outside the app |
| Staff | Rights checked per permission; staff accounts can be changed by a super admin only; audit log written by the server |
| Email functions | The gateway checks the token |
| Secrets | No secrets in answers of the health check; tokens masked in logs |
| Deletion | Clears all personal tables and files; payment records stay |

The database part of these points takes effect with the migrations. This list names topics and not details, because the repository is public.

**Packages:** `npm audit` reports 25 findings for production packages. One is reachable (the framework, see above). The others are build tools or code paths that the app does not use.

## 13. Speed

| Measure | Before | Now |
|---|---|---|
| Main file of the app | 2,270 kB (590 kB compressed) | 1,617 kB (486 kB compressed) |
| Translations | 21.8 kB | 8 kB |

- One icon import had pulled the whole icon library into the first load.
- User lists and plan counts are filtered on the server instead of loading thousands of rows.
- Admin pages stop polling in the background; waiting orders that can never fill no longer run every five minutes.

## 14. Tests and results

Run on 24 December 2026 on the state of this report.

| Check | Before | Now |
|---|---|---|
| Vitest | 398 passed, 22 failed | **653 passed, 0 failed**, 8 skipped |
| Shared practice cash, shorts, reserved cash and job timeouts, added later | – | 45 database checks on a throwaway Postgres 17.12; Vitest now 693 passed, 0 failed. Portfolio and tickets were also tried in a browser as a guest |
| Types, app | No errors | No errors |
| Types, functions | – | 2 messages caused by the local check setup, none in changed code |
| ESLint, 415 touched files | 1,020 findings | 807 findings; hook rule violations 6 → 0 |
| Migrations | – | Six suites passed on a throwaway Postgres 17.5 (PGlite) with the live definitions; each file applied twice |
| Payments | – | 119 tests of handlers and rules, 40 database checks; six faults put in on purpose were all noticed |
| Browser | – | 22 admin pages and 43 app screens without a crash |

The 8 skipped tests need the Lovable command line tool. Of the 22 old failures one was a real bug (option margin); the others expected older behaviour.

**Not run:** store sandboxes, end-to-end tests with a real account, iOS. The Android debug build was installed and opened on one phone. The Playwright setup in the project needs a private Lovable package and contains no tests.

## 15. Build status

| Target | Result |
|---|---|
| Website (`vite build`) | Passed |
| Android (`compileReleaseJavaWithJavac`) | Passed; no signed bundle was made |
| iOS | **Not built**, needs a Mac |

## 16. Remaining known issues

| Issue | Why it is open | Needed |
|---|---|---|
| Nothing of this is live | Needs the owner's approval | [Release order](#release-order) |
| Purchases not tested with a store | No test accounts or devices | [What is needed](PAYMENT_AUDIT.md#what-is-needed) |
| Google and Razorpay webhooks not set up | Console access | [Setup](PAYMENT_DOCUMENTATION.md#setup-outside-the-code) |
| Migration `20261215140000_drop_daily_rewards` deletes data and leaves a job that needs what it removes | Decision of the owner | Leave it out until then |
| Limit, after-market, bracket and SIP orders are offered as Pro, but open to all | Business decision | Enforce it or change the text |
| Indian market data comes from private endpoints of other companies | Rights unclear | Contract or licensed source |
| Contract details of F&O are due for a check | Exchange circulars | Admin → F&O controls |
| Holidays for 2027 are provisional | List of the exchange | Admin → F&O controls |
| Framework gap closed only by a workaround | The upgrade needs new patch pins and a device test | Capacitor 8.5.1 or newer |
| Watched ads are reported by the app | Needs a setting in AdMob | Server confirmation by AdMob |
| The move to the own Supabase project is half finished: payment, email and push secrets, most scheduled jobs, webhooks and the website are missing there | Needs console access and decisions of the owner | [Two backends](ARCHITECTURE.md#two-backends) |
| On the own project each F&O trade copies the F&O cash over the stock cash, so it can undo the cash effect of an earlier stock trade | Fixed and live since 24 December 2026: migration `20261224121000_fno_shared_cash` and five F&O functions. No balance was changed. Not yet tried with a signed-in account | Decide on the one-time correction of balances that were overwritten before |
| Closing a short in the cloud, SIP purchases next to waiting orders, and shorts in leaderboards are counted wrongly | Live on the own project since 24 December 2026: migrations `20261224130000` (own project only) and `20261224140000`. The part in the app comes with the next app version | Apply `20261224140000` on Lovable Cloud; release the app |
| About 40% of scheduled calls report a timeout although the job runs | Live on the own project since 24 December 2026: migration `20261224150000_job_http_timeout` | Apply it on Lovable Cloud |
| 168 generated files are tracked by git | The index was not touched | `git rm -r --cached`, see below |
| Six npm packages are not imported | Changes go through Lovable | Remove them there |
| The flag `experimental_ui` and the columns `rollout_percentage` and `target_roles` have no effect | The app no longer offers them; the flag is marked "Not used" in Admin. The database rows stay, nothing was deleted | Remove them with a later migration, or build the features |

Generated files: `android/.gradle`, `android/capacitor-cordova-android-plugins/build`, `graphify-out/cache`, `supabase/.temp`.

Packages: `@hookform/resolvers`, `@emotion/is-prop-valid`, `date-fns`, `@tailwindcss/typography` and two `@lovable.dev/vite-plugin-*`.

## 17. Recommended next steps

1. Release in the order below and test one purchase per store.
2. Upgrade Capacitor and remove the workaround.
3. Run types and tests on every push (GitHub Actions).
4. Finish the move to the own Supabase project, then use a further project as staging.
5. Clarify the rights to the Indian market data.
6. Add server confirmation for rewarded ads.
7. End-to-end tests for sign-in, buying, selling and checkout.
8. Split the largest screens (for example `BacktestPage`, `AdminStatisticsPage`) when they are changed next.

## Release order

For each backend on its own. **Own project: steps 1 to 4 are done** (24 December 2026; the backup was one of the functions and database definitions, not of the data). The migrations of 24 December (`20261224*`) and the five F&O functions are live there too. Steps 5 to 7 are open. Lovable Cloud: nothing is done.

1. **Backup** of the database.
2. **Function `manage-credits`.** Needs no migration.
3. **Migrations** by name, from `20261126120000` to `20261223150000`, **without** `20261215140000_drop_daily_rewards`. List: [DATABASE.md](DATABASE.md#migrations). Then `20261224120000` to `20261224150000`; the first three only on the own project.
4. **All other functions.** `paper-trade` never before migration `20261215120000`, otherwise every stock trade fails. Until then no full deployment of the functions from the main branch.
5. **Secrets and consoles:** Google notifications, Razorpay webhook and plan ids, Apple notification address. [Steps](PAYMENT_DOCUMENTATION.md#setup-outside-the-code)
6. **Test purchases** in each store. [Checklist](PAYMENT_DOCUMENTATION.md#testing)
7. **Website and apps.**

After step 4 expect that some waiting orders end and release their cash, that prices of some US holdings are corrected, and that plans whose paid time is over end.

## Main changed files

| Area | Files |
|---|---|
| Payments, server | `supabase/functions/_shared/payments/*`, `_shared/google-play-payments.ts`, `_shared/apple-payments.ts`, `_shared/notify-payment.ts`, `_shared/auth/googleOidc.ts`, functions `verify-payment`, `finalize-google-play-purchase`, `payment-webhook`, `retry-pending-purchases`, `reconcile-*`, `verify-apple-purchase`, `apple-notifications`, `razorpay-*`, `process-billing-events`, `manage-credits` |
| Payments, app | `src/lib/billingService.ts`, `appleBillingService.ts`, `razorpayService.ts`, `src/pages/CreditsPage.tsx`, `src/hooks/useSubscription.ts`, `BillingPlugin.java` |
| Trading | `src/lib/localDb/storeAdapter.ts`, `upgradeSync.ts`, `tradingRepo.ts`, `src/stores/tradingStore.ts`, `cryptoStore.ts`, `_shared/market/*`, `_shared/options/ledger.ts`, functions `paper-trade`, `execute-limit-orders`, `refresh-paper-position-prices`, `gtt`, `gtt-eval`, `notify-milestones` |
| Admin | `src/pages/admin/*`, `src/components/admin/*`, `src/lib/adminRequests.ts`, `src/lib/localDateTime.ts`, functions `admin-*`, `purge-account-deletions`, `_shared/auth/*`, `_shared/accountDeletion.ts` |
| AI and progress | `src/lib/aiErrors.ts`, `src/lib/aiJobRunner.ts`, `src/lib/tradeMarkets.ts`, `src/lib/achievementIcons.ts` |
| Security | `ProxyNavigationGuardPlugin.java`, `MainActivity.java`, `MainViewController.swift`, `supabase/config.toml`, `_shared/featureFlags.ts` |
| Look | `src/index.css`, `src/components/admin/admin.css` |
| Database | Migrations `supabase/migrations/20261223*.sql` (six) and `20261224*.sql` (four) |
| Tests | `src/test/payments/*`, `waitingOrders`, `tradingLedger`, `tradeMarkets`, `criticalRequests`, `adminSchedules`, `aiErrors`, `aiJobRunner`, `nativeLinkGuard`, `emailFunctionGateway` |

Other sessions worked in the same folder at the same time, mainly on the F&O option chain, logos and offline start. Their changes are not part of this report, but the test and build results above include them.

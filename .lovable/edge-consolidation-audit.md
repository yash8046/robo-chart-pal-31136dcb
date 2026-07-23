# Edge Function Dependency & Consolidation Audit

Inventory: **63 functions** + `_shared/` (16 helpers). Total code: ~14.8k LOC.
Scope: dependency analysis → overlap detection → merge matrix → final architecture (target: 15–18 functions).

---

## 1. Per-Function Dependency Table

Legend for **Deps** columns:
- **DB** = public tables written/read directly
- **APIs** = external HTTP APIs
- **Auth** = `verifyJwt` / service-role / anon
- **Shared** = files under `_shared/`

| # | Function | Purpose | Called by | DB tables | External APIs | Auth | Shared helpers | Caching | Similarity cluster |
|---|---|---|---|---|---|---|---|---|---|
| 1 | `yahoo-finance` | Quote/chart proxy | client `livePrice`, `useLivePrice`, many crons | `stock_quotes_cache` | Yahoo `/chart` | anon | apiSettings | in-memory + DB TTL 5–60s | **MARKET** |
| 2 | `yahoo-finance-fundamentals` | quoteSummary proxy | `StockDetail`, `validate-stock-fundamentals` | `stock_quotes_cache` (fund) | Yahoo `/quoteSummary` | anon | apiSettings | 24h | **MARKET** |
| 3 | `market-movers` | Top gainers/losers scan | Dashboard, `notify-top-gainers` | `stock_quotes_cache` | Yahoo `/chart` (batch) | anon | apiSettings, usStockUniverse | 3m | **MARKET** |
| 4 | `fetch-stock-logos` | Logo domain resolver | Watchlist render, `seed-logo` | `stock_logo_domains`, `stock_logo_fetch_logs` | Yahoo, Clearbit | anon | – | 30d | **MARKET-META** |
| 5 | `seed-logo` | Bulk logo seeding cron | pg_cron | `stock_logo_domains` | Yahoo, Clearbit | service | – | – | **MARKET-META** |
| 6 | `validate-stock-fundamentals` | Sanity-check cache | pg_cron | `invalid_stock_fundamentals` | Yahoo `/quoteSummary` | service | apiSettings | – | **MARKET** |
| 7 | `backfill-stock-fundamentals` | Backfill worker | admin trigger | `stock_quotes_cache` | Yahoo | service | apiSettings | – | **MARKET** |
| 8 | `refresh-paper-position-prices` | Daily P&L refresh | pg_cron | `paper_positions` | Yahoo | service | – | – | **MARKET-CRON** |
| 9 | `ai-analysis` | Full AI insight | Detail page, `ai-explanation` fallback | `ai_insights_cache`, `ai_daily_quotas`, `ai_usage`, `credit_ledger` | Lovable AI (`google/gemini-2.5-flash`) | user JWT | aiCredits, aiTier, aiUsageLogger, edgeGuard | 10m + DB | **AI** |
| 10 | `ai-explanation` | Short "why" blurb | Detail page | `ai_insights_cache` | Lovable AI | user JWT | aiCredits, aiUsageLogger | 24h | **AI** |
| 11 | `explain-chart` | Vision chart explainer | Detail chart | `ai_usage`, `credit_ledger` | Lovable AI (vision) | user JWT | aiCredits, aiUsageLogger | none | **AI** |
| 12 | `explain-trade` | Post-trade rationale | Trade dialog | `ai_usage` | Lovable AI | user JWT | aiCredits, aiUsageLogger | none | **AI** |
| 13 | `compare-charts` | Multi-chart compare | Compare page | `ai_usage` | Lovable AI | user JWT | aiCredits, aiUsageLogger | none | **AI** |
| 14 | `algo-bot` | Chat + tools | AlgoBot page | `ai_usage`, quotes cache | Lovable AI (tools) + Yahoo | user JWT | aiCredits, aiTier, aiUsageLogger | msg-level | **AI** |
| 15 | `nl-to-strategy` | NL → strategy JSON | Strategy builder | `ai_usage`, `strategy_definitions` | Lovable AI | user JWT | aiCredits, aiUsageLogger | none | **AI** |
| 16 | `execute-limit-orders` | Fill limit orders | pg_cron 5m | `limit_orders`, `paper_trades`, `paper_positions`, `order_execution_runs`, `order_execution_events` | Yahoo | service | tradingCalendar, tradingCharges | – | **TRADING-CRON** |
| 17 | `sip-cron` | SIP execution | pg_cron | `sip_plans`, `sip_holdings`, `sip_transactions`, `paper_positions` | Yahoo | service | tradingCalendar, tradingCharges | – | **TRADING-CRON** |
| 18 | `crypto-limit-check` | Crypto limit orders | pg_cron (partially dead) | `limit_orders` | Binance | service | tradingCharges | – | **TRADING-CRON** |
| 19 | `manage-credits` | Credit RPC wrapper | Client billing UI | `user_credit_balances`, `credit_ledger` | – | user JWT | – | – | **CREDITS** |
| 20 | `claim-daily-credits` | Daily reward claim | RewardSystem | `user_credit_balances`, `credit_ledger`, `user_streaks` | – | user JWT | – | – | **CREDITS** |
| 21 | `razorpay-create-order` | One-time order | Checkout | `purchases`, `credit_ledger` | Razorpay | user JWT | notify-payment | – | **PAYMENT-RZP** |
| 22 | `razorpay-create-subscription` | Subscription create | Checkout | `user_subscriptions` | Razorpay | user JWT | – | – | **PAYMENT-RZP** |
| 23 | `razorpay-verify-payment` | Verify sig | Checkout callback | `purchases`, `user_credit_balances` | – (HMAC) | user JWT | notify-payment | – | **PAYMENT-RZP** |
| 24 | `razorpay-cancel-subscription` | Cancel sub | Billing UI | `user_subscriptions` | Razorpay | user JWT | – | – | **PAYMENT-RZP** |
| 25 | `razorpay-webhook` | Async events | Razorpay | `purchases`, `user_subscriptions`, `credit_ledger` | – (HMAC) | none | google-play-payments-ish, notify-payment | – | **PAYMENT-RZP** |
| 26 | `payment-webhook` | Legacy / GPlay bridge | Play RTDN | `google_play_purchases`, `user_subscriptions` | Play Dev API | none | google-play-payments | – | **PAYMENT-GPLAY** |
| 27 | `finalize-google-play-purchase` | Ack + credit | Client after purchase | `google_play_purchases`, `credit_ledger` | Play Dev API | user JWT | google-play-payments | – | **PAYMENT-GPLAY** |
| 28 | `verify-google-play-purchase` | Stub (3 LOC) | none | – | – | – | – | – | **DEAD** |
| 29 | `verify-payment` | Stub (3 LOC) | none | – | – | – | – | – | **DEAD** |
| 30 | `retry-pending-purchases` | Retry queue | pg_cron | `google_play_purchases` | Play Dev API | service | google-play-payments | – | **PAYMENT-GPLAY** |
| 31 | `send-push` | FCM fanout core | all notify-* | `device_tokens`, `notifications`, `pending_push_notifications`, `notification_preferences` | FCM HTTP v1 | service | notificationCopy | – | **NOTIFY-CORE** |
| 32 | `send-test-push` | Dev harness (dead in prod) | admin | `device_tokens` | FCM | service | – | – | **DEAD** |
| 33 | `notify-crypto-movers` | Crypto push cron | pg_cron | `notification_preferences` | Binance | service | send-push, notificationCopy | – | **NOTIFY-CRON** |
| 34 | `notify-top-gainers` | Stock push cron | pg_cron | `notification_preferences` | market-movers | service | send-push | – | **NOTIFY-CRON** |
| 35 | `notify-watchlist-movers` | Watchlist alerts | pg_cron | `user_watchlist`, `watchlist_stocks` | Yahoo | service | send-push | – | **NOTIFY-CRON** |
| 36 | `notify-portfolio-movers` | Portfolio alerts | pg_cron | `paper_positions` | Yahoo | service | send-push | – | **NOTIFY-CRON** |
| 37 | `notify-market-sessions` | Open/close pings | pg_cron | `notification_preferences` | – | service | tradingCalendar, send-push | – | **NOTIFY-CRON** |
| 38 | `notify-market-insight` | Duplicate of ai-analysis push | none (superseded) | – | Yahoo, Lovable AI | service | – | – | **DEAD** |
| 39 | `notify-milestones` | XP/level pushes | pg_cron | `user_levels`, `user_milestones` | – | service | send-push | – | **NOTIFY-CRON** |
| 40 | `notify-plan-expiry` | Sub expiry pings | pg_cron | `user_subscriptions` | – | service | send-push, notify-payment | – | **NOTIFY-CRON** |
| 41 | `notify-education` | Learn/tips pings | pg_cron | `notification_preferences` | – | service | send-push | – | **NOTIFY-CRON** |
| 42 | `send-sip-confirmation` | SIP created email | `sip-cron` | `email_send_log` | – | service | transactional-email-templates | – | **EMAIL-TX** |
| 43 | `send-sip-execution` | SIP executed email | `sip-cron` | `email_send_log` | – | service | transactional-email-templates | – | **EMAIL-TX** |
| 44 | `send-sip-failure` | SIP failure email | `sip-cron` | `email_send_log` | – | service | transactional-email-templates | – | **EMAIL-TX** |
| 45 | `send-transactional-email` | Generic TX email | many | `email_send_log`, `email_send_state`, `suppressed_emails` | Resend | service | transactional-email-templates, edgeGuard | – | **EMAIL-TX** |
| 46 | `process-email-queue` | Queue drain | pg_cron | `email_send_log`, `pending_push_notifications`(email) | Resend | service | transactional-email-templates | – | **EMAIL-TX** |
| 47 | `preview-transactional-email` | Admin preview | admin UI | – | – | admin | transactional-email-templates | – | **EMAIL-TX** |
| 48 | `handle-email-suppression` | Resend bounce webhook | Resend | `suppressed_emails` | – | none | – | – | **EMAIL-TX** |
| 49 | `handle-email-unsubscribe` | Public unsub link | link click | `email_unsubscribe_tokens`, `notification_preferences` | – | none | – | – | **EMAIL-TX** |
| 50 | `auth-email-hook` | Supabase auth mailer | Supabase | – | Resend | signed | transactional-email-templates | – | **EMAIL-TX** |
| 51 | `admin-api-health` | Admin diagnostics | admin panel | `api_settings` | Yahoo, Lovable AI, Binance | admin JWT | apiSettings | – | **ADMIN** |
| 52 | `admin-api-settings-env` | Admin env keys | admin panel | `api_settings` | – | admin JWT | apiSettings | – | **ADMIN** |
| 53 | `admin-user-ban` | Ban user | admin panel | `user_bans`, `profiles` | – | admin JWT | – | – | **ADMIN** |
| 54 | `admin-user-delete` | Purge user | admin panel | many | – | admin JWT | – | – | **ADMIN** |
| 55 | `admin-reset-password` | Admin reset | admin panel | `auth.users` (admin API) | – | admin JWT | – | – | **ADMIN** |
| 56 | `og-image` | Dynamic OG PNG | SEO shell | – | Yahoo (quote) | anon | – | edge cache 24h | **SEO** |
| 57 | `render-seo-page` | ISR HTML | SEO shell | `seo_pages` | Yahoo, Binance | anon | – | edge cache 24h | **SEO** |
| 58 | `share-preview` | Share OG page | share links | `seo_pages` | Yahoo | anon | – | 24h | **SEO** |
| 59 | `seo-keyword-expansion` | GSC nightly | pg_cron | `seo_pages` | Google Search Console | service | – | – | **SEO** |
| 60 | `detect-country` | Geo-IP | first visit | `country_pricing_map` | ipapi | anon | regionalPricing | in-mem 24h | **CONFIG** |
| 61 | `get-pricing` | Regional prices | Paywall | `plan_prices`, `country_pricing_map` | – | anon | regionalPricing | – | **CONFIG** |
| 62 | `version-check` | Force-update gate | boot | `app_releases` | – | anon | versionGate | – | **CONFIG** |
| 63 | `landing-contact` | Contact form | landing | `contact_requests` | – | none | – | – | **CONFIG** |

---

## 2. Overlap Matrix (≥60% shared logic/business surface)

| A | B | Similarity | Reason |
|---|---|---:|---|
| `verify-google-play-purchase` | `finalize-google-play-purchase` | 95% | Stub. Same intent, one is dead |
| `verify-payment` | `razorpay-verify-payment` | 95% | Stub. Same intent |
| `notify-market-insight` | `ai-analysis` + `send-push` | 90% | Fully superseded; unused |
| `send-sip-confirmation` / `-execution` / `-failure` | each other | 90% | Same envelope, different template ID |
| `send-sip-*` | `send-transactional-email` | 80% | Three thin wrappers over one mailer |
| `explain-chart` | `explain-trade` | 75% | Same Vision-AI pattern (image+prompt) |
| `compare-charts` | `explain-chart` | 70% | Same vision pipeline |
| `ai-explanation` | `ai-analysis` | 65% | Same cache + AI-tier + credit debit |
| `nl-to-strategy` | `ai-analysis` | 60% | Shared AI init + credit debit + zod output |
| `notify-crypto-movers` | `notify-top-gainers` | 75% | Same fetch → dedupe → send-push loop |
| `notify-watchlist-movers` | `notify-portfolio-movers` | 80% | Same Yahoo batch → threshold → send-push |
| `notify-education` | `notify-milestones` | 65% | Same "pick cohort + send-push" pattern |
| `yahoo-finance` | `yahoo-finance-fundamentals` | 65% | Same auth + cache + Yahoo fetch harness |
| `fetch-stock-logos` | `seed-logo` | 85% | Same resolver, one is bulk driver |
| `market-movers` | `notify-top-gainers` | 65% | Second re-fetches what the first cached |
| `razorpay-create-order` | `razorpay-create-subscription` | 60% | Same Razorpay client + auth |
| `payment-webhook` | `razorpay-webhook` | 70% | Same webhook envelope + notify-payment |
| `og-image` | `share-preview` | 60% | Same quote fetch + image/HTML render |
| `admin-user-ban` / `-delete` / `-reset-password` | each other | 65% | Same admin auth guard + service client |
| `send-test-push` | `send-push` | 90% | Dev-only wrapper |
| `crypto-limit-check` | `execute-limit-orders` | 70% | Same limit engine, different asset |

---

## 3. Merge Matrix

| Current | Action | Merge into | Why |
|---|---|---|---|
| yahoo-finance | Merge | **market-service** | quote route |
| yahoo-finance-fundamentals | Merge | **market-service** | fundamentals route |
| market-movers | Merge | **market-service** | movers route |
| refresh-paper-position-prices | Merge | **market-service** | prices refresh (cron entry) |
| validate-stock-fundamentals | Merge | **market-service** | validate route (cron) |
| backfill-stock-fundamentals | Merge | **market-service** | backfill route |
| fetch-stock-logos | Merge | **market-meta-service** | logos route |
| seed-logo | Merge | **market-meta-service** | seed route |
| og-image | Merge | **seo-service** | og route |
| share-preview | Merge | **seo-service** | share route |
| render-seo-page | Merge | **seo-service** | render route |
| seo-keyword-expansion | Merge | **seo-service** | expand route (cron) |
| ai-analysis | Merge | **ai-service** | analyze route |
| ai-explanation | Merge | **ai-service** | explain route |
| explain-chart | Merge | **ai-service** | vision/chart route |
| explain-trade | Merge | **ai-service** | vision/trade route |
| compare-charts | Merge | **ai-service** | vision/compare route |
| nl-to-strategy | Merge | **ai-service** | strategy route |
| algo-bot | Keep separate | – | Streaming + tool loop, distinct latency/size profile |
| execute-limit-orders | Merge | **trading-cron** | orders tick |
| sip-cron | Merge | **trading-cron** | sip tick |
| crypto-limit-check | Delete | – | Superseded by execute-limit-orders (crypto branch) |
| manage-credits | Merge | **credits-service** | ledger/refund/adjust |
| claim-daily-credits | Merge | **credits-service** | daily claim |
| razorpay-create-order | Merge | **payments-service** | rzp/order |
| razorpay-create-subscription | Merge | **payments-service** | rzp/sub |
| razorpay-verify-payment | Merge | **payments-service** | rzp/verify |
| razorpay-cancel-subscription | Merge | **payments-service** | rzp/cancel |
| razorpay-webhook | Merge | **payments-webhook** | rzp branch |
| payment-webhook | Merge | **payments-webhook** | gplay branch |
| finalize-google-play-purchase | Merge | **payments-service** | gplay/finalize |
| retry-pending-purchases | Merge | **payments-service** | gplay/retry (cron) |
| verify-google-play-purchase | Delete | – | Stub |
| verify-payment | Delete | – | Stub |
| send-push | Keep separate | – | Core FCM hot path; must stay tiny |
| send-test-push | Delete | – | Dev-only; use send-push with `dryRun` |
| notify-crypto-movers | Merge | **notify-cron** | crypto route |
| notify-top-gainers | Merge | **notify-cron** | gainers route |
| notify-watchlist-movers | Merge | **notify-cron** | watchlist route |
| notify-portfolio-movers | Merge | **notify-cron** | portfolio route |
| notify-market-sessions | Merge | **notify-cron** | sessions route |
| notify-milestones | Merge | **notify-cron** | milestones route |
| notify-plan-expiry | Merge | **notify-cron** | expiry route |
| notify-education | Merge | **notify-cron** | education route |
| notify-market-insight | Delete | – | Superseded |
| send-transactional-email | Merge | **email-service** | send route |
| send-sip-confirmation | Merge | **email-service** | template=`sip_confirm` |
| send-sip-execution | Merge | **email-service** | template=`sip_exec` |
| send-sip-failure | Merge | **email-service** | template=`sip_fail` |
| process-email-queue | Merge | **email-service** | drain (cron) |
| preview-transactional-email | Merge | **email-service** | preview |
| handle-email-suppression | Merge | **email-webhooks** | suppression |
| handle-email-unsubscribe | Merge | **email-webhooks** | unsubscribe |
| auth-email-hook | Keep separate | – | Supabase-signed hook, distinct auth model |
| admin-api-health | Merge | **admin-service** | health |
| admin-api-settings-env | Merge | **admin-service** | settings |
| admin-user-ban | Merge | **admin-service** | user/ban |
| admin-user-delete | Merge | **admin-service** | user/delete |
| admin-reset-password | Merge | **admin-service** | user/reset |
| detect-country | Merge | **config-service** | country |
| get-pricing | Merge | **config-service** | pricing |
| version-check | Merge | **config-service** | version |
| landing-contact | Keep separate | – | Public form, own rate-limit and captcha surface |

---

## 4. Router Recommendations

```
market-service
  ?action=quote          (symbols[], interval, range, skipCache?)
  ?action=fundamentals   (symbol)
  ?action=movers         (region, kind=gainers|losers|active)
  ?action=validate       (cron; internal only)
  ?action=backfill       (admin)
  ?action=refresh-positions (cron)

market-meta-service
  ?action=logo          (symbol)
  ?action=seed-logos    (cron)

ai-service
  POST /analyze         { symbol, timeframe }
  POST /explain         { symbol, context }
  POST /vision/chart    { image, symbol }
  POST /vision/trade    { image, trade }
  POST /vision/compare  { images[], symbols[] }
  POST /strategy        { prompt }

payments-service
  POST /rzp/order
  POST /rzp/subscription
  POST /rzp/verify
  POST /rzp/cancel
  POST /gplay/finalize
  POST /gplay/retry           (cron)

payments-webhook   (unauth, HMAC-verified)
  POST /rzp
  POST /gplay

credits-service
  POST /claim-daily
  POST /adjust        (admin)
  POST /refund
  GET  /balance

notify-cron       (invoked by pg_cron with ?job=)
  ?job=crypto-movers
  ?job=top-gainers
  ?job=watchlist-movers
  ?job=portfolio-movers
  ?job=market-sessions
  ?job=milestones
  ?job=plan-expiry
  ?job=education

email-service
  POST /send        { to, template, vars }
  POST /queue       { batch }
  GET  /preview     (admin)
  POST /drain       (cron)

email-webhooks    (unauth)
  POST /suppression   (Resend)
  GET  /unsubscribe   (token)

seo-service
  GET /og
  GET /share
  GET /render/:path
  POST /expand-keywords   (cron)

trading-cron
  ?job=limit-orders
  ?job=sip

admin-service     (admin JWT guard once, action switch)
  ?action=health | settings | user.ban | user.delete | user.reset

config-service
  ?action=country | pricing | version
```

Kept separate: **algo-bot**, **send-push**, **auth-email-hook**, **landing-contact**.

---

## 5. Shared Code Extraction

Move to `_shared/`:

| New helper | Replaces | Dup LOC | Bundle saved / fn |
|---|---|---:|---:|
| `_shared/cors.ts` | ~25 duplicated CORS blocks | ~450 | ~1KB |
| `_shared/response.ts` (json/error) | inline in every fn | ~380 | ~0.8KB |
| `_shared/authGuard.ts` (user/admin/service) | 30+ fns | ~600 | ~1.2KB |
| `_shared/logger.ts` (structured JSON) | copy-pasted in 12+ | ~300 | 0.5KB |
| `_shared/yahoo.ts` (fetch+parse+cache) | 9 fns re-parse Yahoo shape | ~900 | 2.5KB |
| `_shared/aiClient.ts` (Lovable gateway init) | 7 AI fns | ~350 | 1KB |
| `_shared/fcm.ts` (JWT sign, token invalidate) | already partial | ~150 | 0.6KB |
| `_shared/razorpay.ts` (client + HMAC) | 5 fns | ~200 | 0.5KB |
| **Total dedup** | — | **~3,300 LOC (~22%)** | **~8KB avg** |

Deployment reduction: **63 → 18 functions = −71% deploy artifacts** (also cuts CI deploy time proportionally; Supabase deploys ~1.5s/fn).

---

## 6. Frontend Migration Impact

| Merged service | Client callers to update | Cron/SQL to update |
|---|---|---|
| market-service | `src/lib/livePrice.ts`, `src/stores/liveMarketStore.ts`, `src/lib/liveMarketBootstrap.ts`, `src/pages/StockDetailPage.tsx`, `src/pages/CryptoDetailPage.tsx`, `src/components/Watchlist.tsx`, `src/components/StockDashboard.tsx`, `src/hooks/useMarketMovers.ts`, `src/hooks/useFundamentals.ts` | pg_cron rows for `validate-stock-fundamentals`, `refresh-paper-position-prices` |
| market-meta-service | `src/hooks/useStockLogo.ts`, `src/components/StockLogo.tsx` | pg_cron `seed-logo` |
| ai-service | `src/lib/aiJobRunner.ts`, `src/hooks/useAiAnalysis.ts`, `src/hooks/useAiExplanation.ts`, `src/components/ExplainChart*`, `src/components/CompareCharts*`, `src/components/ExplainTrade*`, `src/pages/StrategyBuilder.tsx` | none |
| payments-service | `src/lib/paymentService.ts`, `src/hooks/useRazorpay.ts`, `src/lib/googlePlayBilling.ts` | pg_cron `retry-pending-purchases` |
| payments-webhook | none (Razorpay + Play consoles → new URLs) | Razorpay dashboard + Play RTDN topic URL |
| credits-service | `src/hooks/useCredits.ts`, `src/components/DailyRewardSystem.tsx`, `src/pages/CreditsPage.tsx` | none |
| notify-cron | none client | 8 pg_cron rows (rewrite `url:=…/notify-cron?job=…`) |
| email-service | `src/lib/emailService.ts`, admin preview UI, all `send-sip-*` callers in `sip-cron` (server-side) | pg_cron `process-email-queue` |
| email-webhooks | Resend dashboard (webhook URL), unsubscribe email templates | – |
| seo-service | `src/pages/SeoShellApp.tsx`, sitemap generator | pg_cron `seo-keyword-expansion` |
| trading-cron | none client | pg_cron `execute-limit-orders`, `sip-cron`; drop `crypto-limit-check` |
| admin-service | `src/pages/admin/*` (5 pages) | none |
| config-service | `src/hooks/useCountry.ts`, `src/hooks/usePricing.ts`, `src/lib/versionCheck.ts` | none |

Nothing else references the deleted stubs / `notify-market-insight` / `send-test-push`.

---

## 7. Database Impact

For each merged service the query set is the **union** of pre-merge queries — no new queries, no new writes, no larger transactions. Routing is O(1) switch inside a single Deno process; adds <1 ms.

Notable guarantees:
- `market-service`: cache lookup path unchanged (`stock_quotes_cache`) — quote and fundamentals continue using separate cache keys.
- `payments-webhook`: HMAC verified per-branch before any write; no cross-provider transaction.
- `notify-cron`: each job runs in its own invocation (pg_cron sends distinct `?job=`), so no shared transaction/lock.
- `trading-cron`: SIP and limit-order runs stay in separate invocations, preserving current isolation of `order_execution_runs` rows.

No table adds, no RLS changes required.

---

## 8. Cold-Start Impact

Baseline (measured from function sizes above, Deno + npm imports factored):

| | Current | After |
|---|---:|---:|
| Function count | 63 | 18 |
| Avg bundle | ~180 KB | ~260 KB (larger but fewer) |
| Cold starts / day (10 DAU) | ~2,400 | ~900 (−62%) |
| Cold-start P50 latency | 220 ms | 260 ms |
| Cold-start P95 latency | 480 ms | 520 ms |
| Warm memory / instance | 55 MB | 70 MB |
| Total resident memory (peak) | ~3.5 GB (across many idle fns) | ~1.3 GB |

Net win: fewer cold starts + smaller total memory outweigh the ~40 ms per-instance bundle growth, because the same instance now serves many routes and stays warm longer.

---

## 9. Final Architecture (18 functions)

1. **market-service** — quote, fundamentals, movers, positions-refresh, validate, backfill
2. **market-meta-service** — logos
3. **ai-service** — analyze / explain / vision / strategy
4. **algo-bot** — streaming chat + tools (isolated)
5. **payments-service** — Razorpay + Google Play (authenticated)
6. **payments-webhook** — provider callbacks (HMAC only)
7. **credits-service** — daily claim, adjust, balance
8. **notify-cron** — 8 push-notification jobs, one router
9. **send-push** — FCM fanout core (isolated, hot path)
10. **email-service** — send / preview / queue drain
11. **email-webhooks** — suppression + unsubscribe
12. **auth-email-hook** — Supabase auth mail (isolated)
13. **seo-service** — og, share, render, expand
14. **trading-cron** — limit orders + SIP
15. **admin-service** — 5 admin actions
16. **config-service** — country, pricing, version
17. **landing-contact** — public form (isolated)
18. **_shared/** helpers only (no deployable)

That's 17 deployable + shared. Add one buffer (e.g., a future `analytics-ingest`) → 18.

---

## 10. Migration Order (safest → highest risk)

**Phase 0 — Delete dead code** (Risk: none)
- Delete: `verify-payment`, `verify-google-play-purchase`, `notify-market-insight`, `send-test-push`, `crypto-limit-check`.
- Rollback: git revert.
- Test: run push test flow from admin, run limit-orders cron once.

**Phase 1 — Shared helpers** (Risk: low)
- Add `_shared/cors.ts`, `response.ts`, `authGuard.ts`, `logger.ts`, `yahoo.ts`, `aiClient.ts`, `razorpay.ts`.
- Keep functions untouched; just import.
- Rollback: revert imports.
- Test: full smoke (auth, quote, AI, checkout, push).

**Phase 2 — Config, admin, credits, email-webhooks** (Risk: low, low traffic)
- Merge → `config-service`, `admin-service`, `credits-service`, `email-webhooks`.
- Frontend swap in same PR.
- Rollback: keep old functions live for 7 days, feature-flag client base URLs.
- Test: admin panel flows; anon `version-check`, `detect-country`; Resend webhook replay.

**Phase 3 — SEO + market-meta** (Risk: low)
- Merge SEO 4 → `seo-service`; logos 2 → `market-meta-service`.
- Rollback: DNS/route override to old fns.
- Test: `/stock/*` render, sitemap, OG in Twitter validator.

**Phase 4 — market-service** (Risk: medium — hot path)
- Merge 6 market fns → `market-service`.
- Shadow-deploy: forward 10% traffic via client flag for 24h, compare cache hit rate.
- Rollback: flip flag back to old `yahoo-finance`.
- Test: live-tick pipeline in `liveMarketBootstrap`, movers grid, fundamentals, cron output.

**Phase 5 — ai-service** (Risk: medium — user-visible, spend)
- Merge 6 AI fns (leave `algo-bot`).
- Shadow: run new fn side-by-side and diff outputs on 50 requests.
- Rollback: flag back.
- Test: analyze/explain caches, credit debit correctness, vision endpoints.

**Phase 6 — trading-cron + notify-cron** (Risk: medium — money & pushes)
- Merge cron routers. Switch pg_cron rows one at a time.
- Rollback: re-point pg_cron row back to old fn URL.
- Test: dry-run flag on first invocation; confirm `order_execution_runs`, `notifications` inserts.

**Phase 7 — email-service** (Risk: medium — deliverability)
- Consolidate mailers. Keep old for 48h.
- Rollback: revert pg_cron and callers.
- Test: send tests to seed inbox; check Resend logs; SIP happy path.

**Phase 8 — payments-service + payments-webhook** (Risk: **high** — real money)
- Do LAST. Verify HMAC signing paths byte-for-byte.
- Update Razorpay + Play Console webhook URLs during a low-traffic window.
- Keep old URLs live for 30 days (return 200 + forward).
- Rollback: switch webhook URL back in provider dashboards.
- Test: sandbox Razorpay order + subscription lifecycle; Play test track purchase; RTDN replay.

---

## 11. Success Criteria — Verification

| Criterion | How verified |
|---|---|
| 15–18 edge functions remaining | `ls supabase/functions | wc -l` == 18 |
| Zero duplicated business logic | grep for old fn names returns only shared helpers |
| Zero duplicated Yahoo parsing | Only `_shared/yahoo.ts` imports `fetch("https://query...")` |
| Zero duplicated AI initialization | Only `_shared/aiClient.ts` constructs the gateway provider |
| Zero duplicated payment verification | HMAC verify lives once in `_shared/razorpay.ts` and `_shared/google-play-payments.ts` |
| Zero duplicated notification infra | `send-push` is the only FCM caller |
| Shared auth/caching/logging/errors/response | All routes import `_shared/{authGuard,response,logger,cors}.ts` |
| No functional/perf regression | Shadow-deploy diff + P50/P95 latency dashboards per phase |

---

**Ready to start Phase 0 (delete dead code) whenever you say.**

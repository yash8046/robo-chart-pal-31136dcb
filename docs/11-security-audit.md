# 11 — Security Audit

Status: Batch 5 review done 2026-10-12. Evidence: [LIVE] = catalog queries / linter on the live database; [REPO] = code read; [UNVERIFIED] = not tested. No fixes were applied in Batch 5.

## A. Database linter [LIVE]
244 issues, 4 types: RLS enabled with no policy ×2 (`email_dispatches`, `notification_job_checkpoints` — intentional, server-only); mutable search_path ×1; SECURITY DEFINER callable by anon ×85; callable by signed-in users ×156.

## B. Anon-callable SECURITY DEFINER functions [LIVE]
85 functions. A text scan found **36 with no visible caller check** (no `auth.uid()`, `has_role`, `assert_permission`, `auth.role()` or `service_role` in the body). Includes: `admin_ban_info`, `mark_google_play_entitlement_state`, `claim_billing_events`, `expire_overdue_subscriptions`, `expire_lapsed_plans`, `allocate_daily_subscription_credits`, `ensure_credit_balance`, `record_abuse_event`, `log_user_ip`, `get_order_system_diagnostics`, `ai_analysis_reap_stale`, cleanup_* jobs, `check_rate_limit`, `is_admin`, `is_user_banned`, `has_permission`, `current_plan_id`, `resolve_user_price_country`.
- These are **candidates**: a text scan can miss guards (e.g. owner checks via parameters) and some are harmless lookups. Each needs a line review, then `REVOKE EXECUTE ... FROM anon, authenticated` for server-only ones.
- **Confirmed (KI-13):** `admin_ban_info(_user_id)` has no permission check and anon can execute it; it returns ban reason, detection signals and `banned_by` for any user id. No app caller in `src/` or functions [REPO] — revoke is safe.
- High-risk names to review first (KI-14): `mark_google_play_entitlement_state`, `claim_billing_events`, `expire_*`, `allocate_daily_subscription_credits`, `ensure_credit_balance` — if callable without checks they could alter paid access or credits.

## C. Admin RPCs (F-06-3) [LIVE]
53 `admin_*` functions: 50 call `assert_permission`/role checks; `admin_product_revenue_amount` and `admin_revenue_order_key` are pure helpers (no data access, not definer); `admin_ban_info` see KI-13. Four guarded admin functions are still anon-executable (`admin_list_user_regions`, `admin_orphan_revenue`, `admin_promo_audience_estimate`, `admin_user_region_stats`) — guard rejects them, but EXECUTE should be revoked from anon as defence in depth. F-06-3 closed at catalog level; per-permission mapping not reviewed.

## D. Public-read tables [LIVE]
Policies with `true` for anon/public: `ad_system_config`, `app_releases`, `country_pricing_map`, `crypto_pairs`, `pricing_tiers`, `seo_pages`, `stock_logo_domains`, `watchlist_stocks` (reference data — intended), and anon INSERT on `app_update_events` (telemetry; spam risk only). No user-owned table is publicly readable.

## E. Secrets
Names in doc 14 §6. Rotation history [UNVERIFIED]. The anon key ships in bundles by design; nothing privileged accepts it alone (KI-10, email fix).

## KI-10 — Server function authorization (resolved 2026-10-12)

### Root cause
Seven Edge Functions run with `verify_jwt = false` (the platform default) and had no caller check in code, while using the service-role client or paid AI. Their scheduled jobs sent only the public anon key, so a caller check was never needed for them to "work". Anyone who knew a function URL could trigger paid AI calls, Firecrawl/AI logo upscaling with storage writes, or service-role table writes.

Found alongside it:
- `process-billing-events` let any request through when no `x-worker-secret` header was present.
- `retry-pending-purchases` needed `x-retry-secret`, but its pg_cron job never sent it. Every 15-minute run returned 401: confirmed by a live response at 04:30 UTC on 2026-10-12 (`{"success":false,"error":"unauthorized"}`). Pending Google Play purchases were therefore not being retried.

### Intended callers (from a repo-wide caller search)
| Function | Legitimate callers | Contract now |
|---|---|---|
| ai-explanation | App: `useAIAnalysis`, `useStockAIAnalysis` (signed-in, after `ai-analysis`) | Signed-in user (not banned), 10/min + 60/h per user |
| seed-logo | App: `StockLogo`, `CryptoLogo` (best-effort, errors ignored) | Signed-in user (not banned), 10/min + 30/h per user |
| refresh-paper-position-prices | pg_cron daily | Scheduler/service role only (`cronGuard`) |
| fetch-stock-logos | pg_cron daily | Scheduler/service role only |
| backfill-stock-fundamentals | pg_cron weekly | Scheduler/service role only |
| validate-stock-fundamentals | pg_cron weekly | Scheduler/service role only |
| seo-keyword-expansion | pg_cron daily | Scheduler/service role only |
| process-billing-events | pg_cron 5 min; `razorpay-create-subscription` (sends `x-worker-secret`) | `cronGuard` OR `BILLING_EVENTS_WORKER_SECRET` (constant-time) |
| retry-pending-purchases | pg_cron 15 min; manual admin runs with `x-retry-secret` | `cronGuard` OR `RETRY_PENDING_PURCHASES_SECRET` (constant-time) |

No admin UI calls any of the maintenance functions, so no admin path was needed.

### Changes
- **Code:** the 9 `index.ts` files above. The guard runs before any database write, AI call or outside API call. Rejections return 401 (or 403 when the account is banned, or 429 when the rate limit is hit), with no internal details in the response.
- **Scheduled jobs:** these 7 pg_cron commands now add `x-cron-secret` (from `public.get_cron_secret()`) to their headers. That matches the convention the notify-* and reconcile-* jobs already use.
  - backfill-stock-fundamentals-weekly
  - fetch-stock-logos-daily-backfill
  - refresh-paper-position-prices-daily
  - seo-keyword-expansion-daily
  - validate-stock-fundamentals-weekly
  - retry-pending-purchases-every-15min
  - process-billing-events-every-5min
- **Not changed:** no schema migrations, no secrets, and no client code (the client callers already ignore errors).

### Payment workers: alignment decision
Both workers now accept the shared scheduler credential (`cronGuard`), and their pg_cron jobs use it. The legacy secrets are still accepted, for two reasons:
- `razorpay-create-subscription` kicks `process-billing-events` using `x-worker-secret`.
- `x-retry-secret` stays usable for manual runs.

Payment verification and reconciliation logic were not touched. Rotation is now independent: rotating `cron_secret` doesn't break the worker kick, and vice versa. The legacy secrets can be retired later, once their remaining callers move to the service role.

### Test evidence (executed live, 2026-10-12)
Each function was called with: no credentials · anon key as bearer · forged/expired JWT · wrong `x-cron-secret`/`x-worker-secret`/`x-retry-secret` · a real signed-in user.

| Function | none | anon | forged JWT | wrong secret | signed-in user |
|---|---|---|---|---|---|
| 5 maintenance fns + 2 payment workers | 401 | 401 | 401 | 401 | 401 |
| ai-explanation | 401 | 401 | 401 | 401 | 400 on empty body (auth passed); 200 with valid input (one real AI call) |
| seed-logo | 401 | 401 | 401 | 401 | 400 on empty body; 200 `Protected symbol` for AAPL (no write) |

Real scheduler path (each job's stored command, or the same URL with `x-cron-secret`):

| Job | Result |
|---|---|
| process-billing-events | 200 — scanned 0. The regular 04:35 scheduled run also returned 200 |
| retry-pending-purchases | 200 — checked 20, 3 still pending, 17 failed Google verification. These were the first successful runs since the job broke; the 17 failures are genuine Google responses and need separate review |
| refresh-paper-position-prices | 200 — 510 position prices updated (current_price only) |
| fetch-stock-logos | 200 — 2 checked, 0 added |
| seo-keyword-expansion | 200 — 114 baseline rows upserted |
| validate-stock-fundamentals | Ran past 120 s with no 401. A 401 returns in milliseconds, so auth passed; the final response body was not captured |
| backfill-stock-fundamentals | Request sent; no response captured before writing this. Next proof: the Monday 03:00 UTC run |

Not tested: the ban → 403 path, and rate limit → 429 (`check_rate_limit` fails open if its RPC errors — an existing convention).

### Remaining risks
- The rate limiter fails open, so a database outage would allow unthrottled AI calls.
- The `retry-push-every-15min` cron job targets a function `retry-push` that doesn't exist (dead job, harmless).
- The 17 Google Play purchases that failed verification need investigation (doc 08).

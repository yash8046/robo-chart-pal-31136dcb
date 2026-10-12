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

## F. KI-13 — resolved 2026-10-12
- Function: `public.admin_ban_info(uuid)` (database RPC; no Edge Function wrapper). Callers: none in `src/` or `supabase/functions/`, none in SQL functions or pg_cron [REPO+LIVE]; only the generated types file references it.
- Fix (`drizzle/migrations/0009_ki13_lock_admin_ban_info.sql`): body now calls `assert_permission('panel.read.bans')` (same permission as `admin_list_bans`); EXECUTE revoked from PUBLIC and anon; granted to authenticated and service_role.
- Live tests: no key → 401; anon key → 401 `permission denied for function admin_ban_info`; forged JWT → 401; super_admin session → 200 (returns null — there are currently 0 ban rows); `admin_list_bans` still 200 for the admin.
- Ordinary signed-in user: **not executed live** (needs a second test account). Code evidence: `assert_permission` raises 42501 when `has_permission(auth.uid(), 'panel.read.bans')` is false.
- Alternate paths checked: `admin_list_bans` anon → 401; `admin_user_detail` anon EXECUTE false; `check_my_ban_status` returns only the caller's own ban (anon gets `is_banned:false`); `user_bans` table RLS = admin or own row. `is_user_banned(uuid)` still reveals a yes/no ban flag for any id (KI-14, low).

## G. KI-14 — authorization audit of the 36 flagged functions (report only, no changes)

All 36 are SECURITY DEFINER in `public`, EXECUTE granted to anon **and** authenticated [LIVE `has_function_privilege`]. The database API is reachable with the public key: anon call to `is_admin` returned 200 [LIVE]. Source: database only (`supabase/migrations` / Drizzle); no per-function file path beyond the migration history.

Not executed against write functions (would change real data). "Exploitable" below = privilege confirmed live + write path confirmed in the function body.

### Confirmed vulnerabilities
| # | Function | What an anonymous caller can do | Legit callers | Severity |
|---|---|---|---|---|
| V1 | `mark_google_play_entitlement_state(uuid,…)` | Pass any user id, state `SUBSCRIPTION_STATE_ACTIVE` and a future expiry → writes `user_entitlements` + `user_subscriptions.billing_cycle_end` = free paid plan. No Google verification inside the function. | `_shared/payments/reconcileGooglePlay.ts` (service role, after Google API) | **Critical** |
| V2 | `record_abuse_event(uuid,…)` | Insert fake abuse events for any user; trigger `trg_detect_abuse_event` → `detect_abuse_event` → `auto_ban_user` can ban the victim 24 h and notify/email all admins. | `_shared/edgeGuard.ts` (service role) | **High** |
| V3 | `auto_ban_user(uuid,…)` (found during review; not in the 36 because it calls `is_admin`) | Ban any non-admin user directly for 24 h; spams admins with push + email. | SQL: `detect_abuse_event`, `detect_rapid_trades` (definer — unaffected by revoke) | **High** |
| V4 | `claim_billing_events(int)` | Claims up to 100 `retry_pending` payment events → status `processing`, attempt +1; repeated calls exhaust the 12-attempt limit so purchases never activate. | `_shared/payments/eventInbox.ts` (service role) | **High** |
| V5 | `check_ai_daily_token_quota(uuid,…)` | Burn any user's daily AI quota (DoS). | `edgeGuard.ts` (service role) | Medium |
| V6 | `check_rate_limit(text,text,int,int)` | Fill any rate-limit key → lock users out of AI/logo features; unbounded table inserts. | `edgeGuard.ts` (service role) | Medium |
| V7 | `log_user_ip(uuid,…)` | Forge IP/UA history for any user (feeds multi-account abuse signals). | `edgeGuard.ts` (service role) | Medium |
| V8 | `get_order_system_diagnostics()` | Reads cron job commands (220 chars), last 20 HTTP responses (240 chars of body), order counts, duplicate device-token prefixes. Info leak. | `src/pages/AdminDiagnosticsPage.tsx` (signed-in admin, client) | Medium |

### Low-impact / should be scheduler-only (not exploitable for gain)
| Function | Effect if called by anyone | Legit caller | Class |
|---|---|---|---|
| `expire_lapsed_plans()` | Runs the hourly downgrade early; only already-expired, non-Google, non-grace plans | cron `expire-lapsed-plans-hourly` | Confirmed (low) |
| `expire_overdue_subscriptions()` | Same, daily job | cron `expire-overdue-subscriptions-daily` | Confirmed (low) |
| `allocate_daily_subscription_credits(uuid)` | Applies the normal once-per-day refill for any user; no extra credits | none found | Confirmed (low) |
| `ensure_credit_balance(uuid)` | Idempotent normalisation/refill per plan for any user | 14 SQL functions + claim-daily-credits, manage-credits, aiCredits (service role) | Uncertain — 4.6 KB body, monthly-refill branch needs a line review |
| `ai_analysis_reap_stale(uuid,text)` | Marks jobs >5 min old as expired | SQL `ai_analysis_latest`, `ai_analysis_start_job` | Confirmed (low) |
| `cleanup_diagnostic_retention`, `cleanup_old_notifications`, `delete_expired_notifications`, `cleanup_pg_net_responses`, `cleanup_stock_quotes_cache` | Run retention deletes early (only rows past retention) | their cron jobs | Confirmed (low) |
| `cleanup_cron_job_run_details`, `cleanup_order_execution_events` | Same; deletes job/run history older than 2–7 days | no cron job found (unused?) | Confirmed (low) |

### Protected or intentionally public
| Function(s) | Reason | Class |
|---|---|---|
| 11 trigger functions: `abuse_events_immutable`, `app_releases_single_active`, `auto_claim_orphan_play_purchase`, `enforce_sip_plan_limit`, `handle_new_user`, `log_limit_order_fill_notification`, `log_profile_onboarding_change`, `sync_user_credits_to_balance`, `sync_user_subscriptions_bonus_to_balance`, `tag_tester_purchase`, `trg_recalc_achievement_on_trade` | Return type `trigger`; Postgres refuses direct calls ("trigger functions can only be called as triggers") | Protected |
| `is_admin`, `has_permission`, `is_user_banned`, `current_plan_id` | Used inside RLS policies on ~50 tables (incl. anon-readable `watchlist_stocks`, `app_releases`, `ad_system_config`, `promo_campaigns`); revoking EXECUTE would break those reads. Leak a yes/no or plan name per user id. | Intentionally public (low info leak) |
| `resolve_user_price_country(uuid,…)` | Returns a country code for any user id (minor leak). Caller `_shared/regionalPricing.ts` (service role) | Uncertain — low; revoke from anon/authenticated is safe |

Count check: 8 vulnerable + 11 low/scheduler (counting each name) + 11 triggers + 5 helper/public = 35 in the list + `admin_ban_info` (KI-13) = 36. `auto_ban_user` is an extra find.

### Proposed fixes, by severity (not applied — awaiting approval)
1. **V1, V2, V3, V4:** `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated; GRANT EXECUTE ... TO service_role`. All legit callers use the service role or run inside definer functions/triggers, so nothing should break. No client-version dependency.
2. **V5, V6, V7:** same revoke (callers are all `edgeGuard.ts` with service role).
3. **V8:** add `assert_permission('panel.read.admin')` (or `is_admin(auth.uid())`) inside the function, revoke anon; keep authenticated for the admin page.
4. Scheduler/cleanup functions + `allocate_daily_subscription_credits`, `ai_analysis_reap_stale`, `resolve_user_price_country`: revoke from anon/authenticated; pg_cron runs as postgres and is unaffected.
5. `ensure_credit_balance`: line review first, then revoke from anon/authenticated (all callers are definer SQL or service role).
6. Leave policy helpers granted; optionally make them return false unless `_user_id = auth.uid()` or caller is admin — needs a separate policy review.

Tests after the fix: anon/authenticated → 401/permission denied on each; service-role call path verified by running reconcile-google-play, process-billing-events, an AI explanation (edgeGuard) and the cleanup cron jobs.

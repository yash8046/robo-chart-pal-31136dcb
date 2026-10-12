# 06 — Backend Functions

68 Edge Functions in `supabase/functions/` (Deno). Most set `verify_jwt = false` in `supabase/config.toml` and check callers in code. "Caller check" below was derived by static search of each `index.ts` for guard helpers, role/claim checks and shared-secret headers [REPO]; it is not a runtime test unless marked [LIVE].

## Shared modules (`_shared/`)
`auth/authGuard.ts` (requireUser/Admin/ServiceRole/Hmac), `auth/cronGuard.ts` (service role or `x-cron-secret` = `public.get_cron_secret()`), `edgeGuard.ts` (auth, rate limit, abuse), `http/*`, `db/db.ts`, `market/{batchQuotes,symbols,yahoo}.ts`, `ai/aiClient.ts` (`DEFAULT_CHAT_MODEL = google/gemini-3.6-flash`), `google-play-payments.ts`, `apple-payments.ts` (JWS ES256, x5c chain pinned to Apple Root CA G3), `payments/{razorpay,razorpayProcessor,eventInbox,idempotency}.ts`, `resendEmail.ts`, `notifications/*`, telemetry. Note: `_shared/README.md` says "nothing here is imported yet" — out of date; several modules are in active use.

## Catalog
Caller check legend: **cron** = cronGuard · **svc** = service-role claim · **user** = signed-in user JWT · **admin** = role check · **sig** = provider signature/HMAC · **secret** = custom shared-secret header · **none** = no caller check found.

| Function | Caller check | External calls | Purpose |
|---|---|---|---|
| paper-trade | user | Yahoo, Binance | All client trades; server sets price |
| execute-limit-orders | cron, svc | Yahoo | Fill limit/bracket orders (every 5 min) |
| sip-cron | svc, user | Yahoo | SIP allocations and sell orders |
| refresh-paper-position-prices | cron (doc 11) | Yahoo, Binance | Updates `current_price` (service role inside) |
| send-push | svc, user | FCM | Push; batch mode ≤50 items service-role only |
| notify-crypto-movers / education / market-sessions / milestones / plan-expiry / portfolio-movers / top-gainers / watchlist-movers | cron | Yahoo/Binance | Scheduled pushes |
| send-transactional-email | user (+svc) | Resend gateway | Only app email path; `email_dispatches` claim |
| send-sip-confirmation | user | Resend | |
| send-sip-execution / send-sip-failure | svc | Resend | |
| request-password-reset | none (public by design, rate-limited 3/15 min/address) | Resend gateway | Custom recovery email |
| auth-email-hook | sig | Resend | Auth email hook |
| process-email-queue | svc | — | pgmq email drain |
| preview-transactional-email | Authorization header check | — | Template preview |
| handle-email-unsubscribe | token | — | |
| handle-email-suppression | sig | — | |
| payment-webhook / razorpay-webhook / apple-notifications | sig | — | Provider callbacks |
| razorpay-create-order / create-subscription / cancel-subscription / verify-payment | user (+sig) | Razorpay | |
| verify-payment (Google Play) / finalize-google-play-purchase | user (in shared handler) | Google Play | |
| verify-apple-purchase | user (`resolveAppleRequestUser`) | Apple | |
| process-billing-events | secret (`x-worker-secret`) | — | Billing inbox drain (5 min) |
| retry-pending-purchases | secret (`x-retry-secret`) | Google Play | |
| reconcile-play / razorpay / apple-subscriptions | cron | providers | Hourly reconcilers |
| purge-account-deletions | cron | — | Daily |
| claim-daily-credits, manage-credits, get-pricing, detect-country | user | — | Credits/pricing |
| ai-analysis, algo-bot, compare-charts, explain-chart, explain-trade, nl-to-strategy | user | AI gateway | Credit-metered AI |
| ai-explanation | fixed (doc 11) | AI gateway | AI text — unauthenticated cost exposure |
| admin-user-delete | admin | — | |
| admin-api-health, admin-api-settings-env, admin-reset-password, admin-user-ban | user (+ role check in body/RPC — UNVERIFIED) | various | Admin tools |
| yahoo-finance, yahoo-finance-fundamentals, market-movers | none (public data proxy) | Yahoo | |
| og-image, share-preview, render-seo-page, version-check, landing-contact | none (public by design) | Yahoo/Binance | |
| seed-logo, fetch-stock-logos, backfill-stock-fundamentals, validate-stock-fundamentals, seo-keyword-expansion | fixed (doc 11) | Yahoo / GSC | Maintenance jobs that write with service role |

## Findings (to be fixed outside this documentation task)
- F-06-1 (RESOLVED 2026-10-12, see doc 11): 7 functions use the service role or paid AI with **no caller check**: `ai-explanation`, `refresh-paper-position-prices`, `seed-logo`, `fetch-stock-logos`, `backfill-stock-fundamentals`, `validate-stock-fundamentals`, `seo-keyword-expansion`. Recommended: gate with `cronGuard.ts` (scheduler-only) or `requireUser` (ai-explanation). [REPO, not runtime-tested]
- F-06-2 (RESOLVED: both accept cronGuard; legacy secrets kept for existing callers): `process-billing-events` and `retry-pending-purchases` use their own shared-secret headers instead of `cronGuard.ts`; consolidate.
- F-06-3: admin function role checks need line-level review (doc 11).

## Deploy
Functions deploy automatically from Lovable on change. Outside Lovable: `supabase functions deploy <name>`; `verify_jwt` per `supabase/config.toml`.

## Server-only database functions (KI-13/KI-14, 2026-10-12)
These database functions can be called only with the service-role key (Edge Functions) or from pg_cron/other definer functions — never with the public key or a user session: `mark_google_play_entitlement_state`, `record_abuse_event`, `auto_ban_user`, `claim_billing_events`, `check_ai_daily_token_quota`, `check_rate_limit`, `log_user_ip`, `expire_lapsed_plans`, `expire_overdue_subscriptions`, `allocate_daily_subscription_credits`, `ensure_credit_balance`, `ai_analysis_reap_stale`, `resolve_user_price_country`, and the cleanup_* / `delete_expired_notifications` jobs. `admin_ban_info` requires `panel.read.bans`; `get_order_system_diagnostics` requires an admin session. New callers must use the service-role client.

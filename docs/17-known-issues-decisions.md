# 17 — Known Issues & Decisions

> Issues of October 2026 with their state today. Current list: [PROJECT_AUDIT_REPORT.md](../PROJECT_AUDIT_REPORT.md#16-remaining-known-issues). Decisions: [AGENTS.md](../AGENTS.md#architecture-decisions).

## Open issues
| ID | Issue | Impact | Blocker / next step | Evidence |
|---|---|---|---|---|
| KI-1 | Direct writes to practice-money tables | — | Fixed by migration `20261223130000_close_client_writes.sql`; waiting for release | [REPO] |
| KI-2 | RESOLVED 2026-10-12: two balances below zero | — | See F-02 below | [LIVE] |
| KI-3 | Android Apple Sign-In untested on device; v5.6 broken | Android Apple users land on website | Ship 5.7, device test, then raise minimum build | [REPO] |
| KI-4 | RESOLVED 2026-10-12: credit resets are in the ledger | — | See F-04 below | [LIVE] |
| KI-5 | RESOLVED 2026-10-12: SIP emails use one key per execution | — | See F-11 below | [REPO] |
| KI-6 | Resend delivery webhook not wired | "delivered" never recorded | Add webhook + signing secret | [REPO] |
| KI-7 | Backend tests | Payments, orders, achievements and staff rules are tested since December 2026; functions still do not run in Deno in a test | See `src/test/` | [REPO] |
| KI-8 | No staging environment | Changes hit production directly | See doc 14/16 (Batch 4) | [LIVE] |
| KI-11 | RESOLVED: 17 old Google Play purchases were long expired | — | See KI-11 update below | [LIVE] |
| KI-12 | RESOLVED 2026-10-12: dead job removed | — | See F-10 below | [LIVE] |
| KI-9 | Two migration directories | Risk of double-applying | Rules in doc 05 (Batch 2) | [REPO] |
| KI-10 | RESOLVED 2026-10-12: 7 functions lacked caller checks; payment workers misaligned | — | Fixed and live-tested, see doc 11 | [LIVE] |

## Decisions (why things are the way they are)
Source of truth: root `AGENTS.md`. Summary:
- Trades only via `paper-trade` / server RPCs that set prices themselves — client prices allowed fake fills.
- Scheduler-only functions require service-role or `x-cron-secret` (`cronGuard.ts`) — anon key ships in every bundle.
- App email only via `send-transactional-email` with `email_dispatches` claim/lease — prevents duplicates and abuse.
- Google Play entitlement derives only from Google-confirmed expiry — stored dates are not proof of renewal.
- Push: keyset-paged targeting RPCs, run records in `notification_job_runs`, batch `send-push` (≤50) — function-to-function rate limits.
- Android Apple Sign-In via PKCE with https bridge; only the one-time code crosses the deep link.
- HashRouter for app, BrowserRouter only for SEO shell — Capacitor WebView compatibility.
- Delisted Binance pairs removed; positions in them closed at last known price (2026-10).

## KI-13 — `admin_ban_info` callable without sign-in (RESOLVED 2026-10-12, migration 0009; see doc 11 §F) [LIVE]
SECURITY DEFINER, no permission check, anon EXECUTE. Returns ban reason, detection signals, banned_by for any user id. No app caller. Fix: revoke EXECUTE from anon/authenticated (or add assert_permission).

## KI-14 — anon-callable SECURITY DEFINER functions (FIXED 2026-10-12, migration 0010; doc 11 §H)
21 functions locked to the server (20 server-only + admin guard on diagnostics) plus `auto_ban_user`. Blocking live-tested for all; legit paths live-tested for pricing, credits, AI rate limit, billing worker, purchase retry. Open follow-ups: confirm Google Play mark step on next real purchase/reconcile; confirm daily cleanup/expiry jobs on next run; non-admin user test pending a second test account. 4 RLS helper functions intentionally left callable (low info leak).

## KI-11 update — pending Google Play purchases (2026-10-12) [LIVE logs]
The retry job's failures are Google HTTP 410 "subscription purchase is no longer available ... expired for too long" — these tokens are long-expired subscriptions, not live unrecognised payments. They can be parked as expired after review.

## 2026-10-12 — Forensic audit remediation (F-02, F-04, F-09, F-10, F-11)
- **F-02 resolved [LIVE]:** two negative practice-cash balances were raised to 0. Both predated the server-side trading engine. Verified: zero negative balances remain.
- **F-04 resolved [LIVE]:** `allocate_daily_credits_for_all` and `ensure_credit_balance` now write idempotent `credit_ledger` entries (`daily-refill:<ist-date>`, `monthly-refill:<period_key>`, ON CONFLICT DO NOTHING on the existing (user_id, idempotency_key) unique index). Refills are now fully explainable in the ledger.
- **F-09 resolved [CODE+DEPLOYED]:** `rateLimitCheck` no longer fails open. On `check_rate_limit` RPC failure it enforces the same max/window via a bounded in-memory per-isolate fallback. Deployed to all 8 callers (ai-analysis, ai-explanation, explain-chart, explain-trade, compare-charts, nl-to-strategy, algo-bot, seed-logo).
- **F-10 resolved [LIVE]:** dead cron job 129 `retry-push-every-15min` (target: nonexistent `retry-push`) unscheduled. Verified: 0 remaining.
- **F-11 resolved [CODE+DEPLOYED]:** `send-sip-execution` idempotency key is now `sip-exec-<execution_key>` (unique per SIP execution, passed by sip-cron); day-based key kept only as legacy fallback. Two plans on the same symbol/day now both email; retried executions never double-send.
- **F-01:** replaced by migration `20261223130000_close_client_writes.sql`, see KI-1.
- **F-03 closed:** the 17 Google Play verification failures were confirmed earlier as HTTP 410 long-expired subscriptions, not missed live payments.
- **F-05 open:** Android Apple Sign-In still needs on-device testing (cannot be done from sandbox).
- **F-12 open:** Resend delivery webhook not wired; needs a signing secret from the Resend dashboard (user action).

# 13 — Testing and Quality

> State of October 2026. Commands of today: [README.md](../README.md#tests). Latest results: [PROJECT_AUDIT_REPORT.md](../PROJECT_AUDIT_REPORT.md#14-tests-and-results).

## 1. Automated tests of October 2026
`bunx vitest run` → **10 files, 61 tests, all passing** (4.6 s).

| File | Covers |
|---|---|
| androidAppleHandoff.test.ts | Android Apple PKCE handoff carries only the one-time code |
| appleAuthFlow.test.ts | Apple sign-in flow states, duplicate/cancel handling |
| bracketOrder.test.ts | Bracket order maths |
| tradingCharges.test.ts | Brokerage/fee calculation |
| confidenceEngine.test.ts | AI confidence scoring |
| smcStructure.test.ts, volumeProfile.test.ts | Chart analytics |
| iosNativeAdLayout.test.ts | Ad slot layout |
| layout-fixed-header.test.ts | Fixed header layout |
| example.test.ts | Placeholder |

Config: `vitest.config.ts`, setup `src/test/setup.ts`. Playwright config exists (`playwright.config.ts`, default Lovable preset) but **no e2e specs are in the repo** [REPO].

## 2. Gaps in October 2026
- `paper-trade` function and pt_* RPCs (cash ≥ 0, FIFO, idempotency) — only live-tested manually (doc 07).
- Billing (closed in December 2026: `src/test/payments/`).
- Notifications: batcher, push_alert_claim, email_dispatches lease.
- cronGuard and user/admin guards.
- No Deno tests for Edge Functions; no CI pipeline in repo except `ci_scripts/ci_post_clone.sh` (Xcode Cloud).

## 3. Manual live verification already performed
Recorded in docs 07, 10, 11: trade rejections/double-click/parallel closes; SIP failure email exactly-once; KI-10 401 matrix for 9 functions. These are point-in-time [LIVE] results, not regression tests.

## 4. Not verified
- Android Apple sign-in on a real device (open/background/terminated/cancel/restart).
- Ban → 403 and rate-limit → 429 paths.
- Welcome email live send.

## 5. Release checklist (minimum)
1. `bunx vitest run` green.
2. `npm run build` (runs sitemap + SEO prerender).
3. Manual smoke: sign in (Google, email, Apple iOS/Android), market buy + close, limit order place/cancel, AI explanation.
4. Check `notification_job_runs` failures and `email_dispatches` stuck rows (queries in doc 04).

## 6. Recommended next tests (priority)
1. Deno tests for `_shared/auth/cronGuard.ts` and `paper-trade` validation.
2. SQL tests for pt_market_buy/sell invariants against a branch DB.
3. Playwright smoke for auth + trade on the web build.

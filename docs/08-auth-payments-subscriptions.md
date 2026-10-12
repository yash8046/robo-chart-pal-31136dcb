# 08 — Auth, Payments & Subscriptions

## Authentication [REPO]
Provider: Lovable Cloud Auth (Supabase GoTrue). Methods: email/password, Google, Apple. Roles in `user_roles` (enum `app_role`), checked with `has_role`/`assert_permission`; never from client storage.

| Flow | Implementation |
|---|---|
| Web OAuth | `redirectTo` = same-origin URL; callback `src/pages/AuthCallbackPage.tsx` |
| Native Google | Capacitor Firebase Authentication / system browser + deep link (`src/lib/capacitorAuth.ts`) |
| iOS Apple | Native `@capacitor-community/apple-sign-in` → ID token → Supabase (unchanged) |
| Android Apple | PKCE: `src/lib/androidApplePkce.ts` starts OAuth with `skipBrowserRedirect`; verifier stays on device (10-min TTL). Apple → provider → `https://algoinsight.in/auth/callback?native=1` (allow-listed) → page forwards **only the code** via `intent://` to `com.algo.insight` → app `exchangeCodeForSession` → `setSession`. Handled-once guard for cold/warm start. |
| Password reset | `request-password-reset` → admin `generateLink` → Resend; `ResetPasswordPage` uses `verifyOtp(token_hash)` |

Redirect allow-list behaviour [LIVE]: non-listed `redirectTo` (incl. custom scheme `com.algo.insight://`) silently falls back to `https://algoinsight.in` — root cause of the v5.6 Android bug. Android Apple flow: **not device-tested** (KI-3).

## Billing providers
| Provider | Entry | Verification | Credit grant |
|---|---|---|---|
| Razorpay (web) | `razorpay-create-order/-subscription`, `razorpay-verify-payment` (signature) , `razorpay-webhook` (HMAC) | REST fetch of authoritative subscription state | `process_google_play_payment` with cycle key `razorpay:<subId>:<cycleStart>` |
| Google Play | `verify-payment`, `finalize-google-play-purchase`, `retry-pending-purchases`, `payment-webhook` (RTDN) | Google Play Developer API; entitlement only from Google-confirmed `expires_at` | `process_google_play_payment` |
| Apple | `verify-apple-purchase`, `apple-notifications`, `reconcile-apple-subscriptions` | JWS ES256, x5c chain to pinned Apple Root CA G3 (`_shared/apple-payments.ts`) | via shared grant path [UNVERIFIED line-level] |

## Idempotency and recovery
- Provider events land in `billing_provider_events` (inbox); `process-billing-events` claims batches (`claim_billing_events`), backoff 1/5/15/60/240/1440 min, max 12 attempts; categories retryable / non_retryable / mapping_pending. Unmapped Razorpay plans are parked, never discarded.
- Cycle keys make re-delivery and reconciler runs no-ops.
- Hourly reconcilers: Play (:07), Razorpay (:23), Apple [LIVE cron].
- Orphan Play purchases: `orphan_play_purchases`, `claim_orphan_play_purchase`.
- Plan expiry: `expire_lapsed_plans` hourly, `expire_overdue_subscriptions` daily.

## Plans [REPO, `razorpayProcessor.ts`]
starter_plus 20 monthly credits · trader 100 · pro 250; daily 5. Pricing per country: `plan_prices`, `country_pricing_map`, `get-pricing`.

## Open items
KI-3 (Android Apple device test, min build 57), KI-4 (ledger resets).

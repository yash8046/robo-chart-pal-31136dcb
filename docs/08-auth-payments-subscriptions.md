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

## Payments

Products, flows, states, refunds, console setup and troubleshooting are in [PAYMENT_DOCUMENTATION.md](../PAYMENT_DOCUMENTATION.md); what was tested is in [PAYMENT_AUDIT.md](../PAYMENT_AUDIT.md).

## Open items
KI-3 (Android Apple sign-in on a real device).

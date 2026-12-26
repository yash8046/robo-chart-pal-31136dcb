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

Products, flows, states, refunds, console setup and troubleshooting are in [PAYMENT_DOCUMENTATION.md](PAYMENT_DOCUMENTATION.md); what was tested is in [PAYMENT_AUDIT.md](PAYMENT_AUDIT.md).

## Open items
Not tested yet (Android Apple sign-in on a real device).

Before the app opens Apple's page (Android and web) it asks the backend whether the provider is ready (`assertAppleReachable` in `src/lib/appleAuthFlow.ts`). With a missing or refused setup the user gets a sentence instead of a page with raw error text.

## Apple sign-in: what the owner has to enter

iOS needs only the bundle id `com.algo.insight` in the list of client ids. Android and the web also need a Services ID and a secret, in Supabase → Authentication → Providers → Apple:

1. Apple Developer → Identifiers → Services IDs: `com.algo.insight.web` exists. Add the return URL `https://<project ref>.supabase.co/auth/v1/callback` of **each** backend and the domains.
2. Apple Developer → Keys: a key with "Sign in with Apple". The `.p8` file can be downloaded once. Never put it into this repository.
3. Create the client secret from Team ID, Key ID, Services ID and the `.p8` file. **It is valid for six months at most; put the date into a calendar.**
4. In Supabase: Client IDs `com.algo.insight.web,com.algo.insight`, then the secret.
5. Authentication → URL Configuration: allow `https://algoinsight.in/auth/callback` and `https://algoinsight.in/auth/callback?native=1`.

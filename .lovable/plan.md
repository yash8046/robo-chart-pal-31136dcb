# Fix Apple Sign In across web and Android

## Root cause already confirmed

- The live web/Android Apple authorization request currently sends the native iOS bundle ID, `com.algo.insight`, to Apple.
- Web/Android must send the Apple Services ID, `com.algo.insight.web`; the backend callback remains the existing authentication callback.
- The current callback code can decide that authentication failed before the redirected session has finished loading.
- Android starts OAuth directly with an app-scheme redirect, while the project already contains a hosted relay design; these competing paths make completion unreliable.
- Profile setup is performed by a multi-table signup trigger. Authentication completion and profile readiness are not currently reconciled as separate states.

## Implementation

1. **Preserve native iOS**
   - Leave the native Apple authorization client ID, nonce flow, identity-token exchange, entitlements, and callback behavior unchanged.

2. **Correct web/Android provider configuration**
   - Verify the Apple provider uses `com.algo.insight.web` as its primary Services ID for browser OAuth.
   - Keep `com.algo.insight` as an additional authorized client ID for native iOS token exchange.
   - Re-check the generated Apple authorization URL and confirm it contains the Services ID and the existing backend callback.

3. **Unify browser OAuth completion**
   - Route website Apple sign-in through a public callback page.
   - Route Android Apple sign-in through the hosted callback relay, then return to `com.algo.insight://auth/callback`.
   - Support both PKCE authorization-code and token callbacks without exposing credentials.
   - Wait for a verified authenticated user using auth-state events plus bounded retries instead of treating the first empty session as failure.

4. **Separate authentication from profile setup**
   - Add an authenticated, idempotent account-setup operation keyed by the authenticated user ID.
   - Preserve Apple private-relay email addresses and accept missing names on repeat Apple logins.
   - Only enrich a blank name when Apple provides one; never require it.
   - Existing users sign in normally; missing application records are repaired after authentication.

5. **Errors and diagnostics**
   - Map cancellation, provider failure, and post-authentication setup failure to distinct messages.
   - Add development-only milestone logs without tokens, authorization codes, passwords, keys, or secrets.

6. **Verification**
   - Add focused tests for new/existing users, delayed session hydration, cancellation, missing names, private-relay emails, and duplicate-safe setup.
   - Verify the web initiation URL and Android deep-link return path.
   - Confirm the native iOS implementation remains unchanged by reviewing its diff and running focused checks.

## External configuration boundary

Apple’s Services ID ordering is stored in the authentication provider settings, not frontend code. If the existing private credential entry cannot be edited through available project tools, the implementation will identify that single required backend setting precisely rather than replacing it with managed credentials or exposing secrets.
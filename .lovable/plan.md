# Fix website Sign in with Apple

## Goal
Make website Apple sign-in use the standard browser redirect flow while preserving native iOS Sign in with Apple unchanged.

## Changes
- Separate the Apple entry points explicitly: native iOS uses the existing native provider; browsers always use backend Apple OAuth; Android keeps its browser-to-app relay.
- Use the public same-origin `/auth/callback` page for website returns and keep the internal Apple Services ID out of frontend code and visible UI.
- Harden callback completion so it waits for an authenticated session, reports cancellation/provider errors accurately, and provisions the application account separately and idempotently.
- Add regression tests proving Safari/web cannot enter the native iOS branch and that delayed callback sessions do not become false signup failures.
- Verify the generated website authorization request goes to Apple and inspect which client identifier the backend sends. If the private Apple provider still sends the native App ID, report that configuration blocker precisely rather than masking it in code.

## Validation
- Run focused Apple callback tests and TypeScript checks.
- Exercise the website sign-in button and callback route in a browser, without completing or collecting Apple credentials.
- Confirm native iOS Apple code and Android Google authentication remain unchanged.

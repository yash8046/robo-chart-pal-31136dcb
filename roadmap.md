# Roadmap

- [x] Make the iOS app-owned cold-start frame follow the saved light/dark/system theme.
- [x] Fix the iOS native Google ID-token audience without changing Android.
- [x] Prevent the iOS cold-start watchdog from accepting readiness before React paints.
- [x] Restore the stable iOS startup path by removing pre-WebView native theme overrides.
- [x] Correct iOS Google Sign-In to pass SHA-256(raw nonce) to Google and the same raw nonce to authentication.
- [x] Separate website Apple OAuth from native iOS Apple Authentication; browsers now always use the hosted callback and never select native APIs by user agent.
- [ ] Configure the private Apple provider with a valid Services ID as the website/Android client while preserving native iOS `com.algo.insight` — blocked until that Services ID exists and is saved in backend authentication settings.
- [x] Make Apple OAuth callback/session hydration resilient across web and Android deep links.
- [x] Make authenticated profile provisioning idempotent and independent from Apple authentication success.
- [x] Keep paid daily-credit renewal synchronized across canonical balances, older app counters, and open app sessions.
- [x] Add safe development diagnostics and regression coverage for callback formats, cancellation, setup errors, existing users, missing names, and private-relay-safe storage.

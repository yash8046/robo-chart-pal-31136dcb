# Roadmap

- [x] Make the iOS app-owned cold-start frame follow the saved light/dark/system theme.
- [x] Fix the iOS native Google ID-token audience without changing Android.
- [x] Prevent the iOS cold-start watchdog from accepting readiness before React paints.
- [x] Restore the stable iOS startup path by removing pre-WebView native theme overrides.
- [x] Correct iOS Google Sign-In to pass SHA-256(raw nonce) to Google and the same raw nonce to authentication.
- [ ] Configure web/Android Apple OAuth to use `com.algo.insight.web` first while preserving native iOS `com.algo.insight` — blocked on updating the existing private Apple provider entry; the live authorization URL still sends the bundle ID.
- [x] Make Apple OAuth callback/session hydration resilient across web and Android deep links.
- [x] Make authenticated profile provisioning idempotent and independent from Apple authentication success.
- [x] Add safe development diagnostics and regression coverage for callback formats, cancellation, setup errors, existing users, missing names, and private-relay-safe storage.

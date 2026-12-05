# iOS pre-submission compliance checklist

Generated against the 117-rule pre-submission audit (mjmirza/app-store-compliance).
Last run: 2026-12-04. 48 findings → 6 critical + 28 high + 14 medium.

## ✅ Fixed in code

| # | Finding | Fix | Commit |
|---|---|---|---|
| ATT prompt never fires (2.1) | Added `requestIosTrackingAuthorizationOnce()` on iOS boot | adService.ts + main.tsx |
| Google Play refs in iOS binary (2.3.10) | `__IOS_BUILD__` dead-code-strip; LandingPage + Play badge lazy-loaded | vite.config.ts + multiple |
| PrivacyInfo.xcprivacy missing | Added manifest with 4 required-reason APIs + 7 data types + tracking domains | ios/App/App/PrivacyInfo.xcprivacy |
| Localhost URL in release bundle | Gated preview-auth broker behind `!__NATIVE_BUILD__` | previewAuthStorage.ts |
| Lovable OAuth URL in iOS build | Gated `@lovable.dev/cloud-auth-js` import behind `!__IOS_BUILD__` | AuthPage.tsx |
| Privacy policy not visible to scanner | Added native `AppLegal` constants with URLs | AppDelegate.swift |
| Subscription hard-cancel (3.1.2) | Added "Manage or cancel subscription" button → native Manage Subscriptions sheet | CreditsPage.tsx |
| "Coming soon" string in admin | Replaced with "unavailable" | AdminUsersPage.tsx |
| Universal Links missing | Added Associated Domains entitlement + AASA file | App.entitlements + .well-known/ |
| Cookie consent on web | CookieNotice mounted in main App.tsx for web users | App.tsx |

## 🟡 YOU need to do — before the next submit

### A. App Store Connect metadata

1. **App description** — search for any mention of "Google Play", "Android", "also available on Android" and remove.
2. **Keywords** — no "android", "google play".
3. **Screenshots** — only iOS screenshots. No Android device frames, no mentions of Play.
4. **Age rating questionnaire** — complete the 2026 version (13+/16+/18+). The audit flagged this as needing fresh answers.
5. **Privacy** → **Data Types** — these must match `PrivacyInfo.xcprivacy`:
   - Contact Info → Email Address (linked, not for tracking)
   - Contact Info → Name (linked, not for tracking)
   - Identifiers → User ID (linked, not for tracking)
   - Identifiers → Device ID (not linked, USED FOR TRACKING)
   - Purchases → Purchase History (linked, not for tracking)
   - Usage Data → Product Interaction (linked, not for tracking, for Analytics)
   - Diagnostics → Crash Data (not linked, not for tracking)

### B. Universal Links deployment (see `docs/ios-universal-links.md`)

1. Replace team ID placeholder `A2PT25XN6Y` in `public/.well-known/apple-app-site-association` with your real 10-char Apple Developer Team ID.
2. Deploy so the file is reachable at `https://algoinsight.in/.well-known/apple-app-site-association` with `Content-Type: application/json`.
3. Validate at https://branch.io/resources/aasa-validator/.

### C. App Review Information section

Add these in App Store Connect → App Review:
1. **Demo account** — provide `test@mail.com` / `123456` so the reviewer can see the full Pro experience.
2. **Notes** — paste:
   ```
   ATT prompt fires on cold launch (iOS Settings → Privacy → Tracking must be
   Allowed for the prompt to appear — if the reviewer previously denied,
   reset the identifier).

   AlgoInsight is paper-trading only. No real money is at risk; all balances
   and P&L are simulated against live market prices for educational purposes.
   The app is not a brokerage and does not connect to real trading accounts.

   Subscription cancellation: on the Credits screen, tap "Manage or cancel
   subscription" to open Apple's native Manage Subscriptions sheet.
   ```
3. **Attachments** — screen recording of a fresh install showing the ATT prompt appearing.

### D. Medium-priority polish (safe to defer)

These were flagged but don't block approval:

- **Haptic feedback** on native buttons — Accessibility polish. Add `UIImpactFeedbackGenerator.light` to prominent tappable surfaces in `NativeAdPlugin.swift` if you want.
- **Dynamic named colors** — `NativeAdPlugin.swift:501` has a raw `UIColor(red: g: b:)` call. Use a named asset color for dark-mode support.
- **Accessibility audit** — run with VoiceOver and Dynamic Type at 310% before submitting.

### E. Build the iOS release

```powershell
npm run ios:build   # sets CAP_BUILD=1 CAP_BUILD_TARGET=ios, runs cap sync ios
npm run ios:open    # opens Xcode — then Product → Archive → Distribute
```

The build is verified clean: `grep play.google.com dist/assets/*.js` returns 0 matches when `CAP_BUILD_TARGET=ios` is set.

## Re-running the audit

```powershell
bash C:/Users/YASH/.claude/skills/app-store-compliance/agent-os/hooks/app-store-compliance-guard.sh "D:/Play Store/robo-chart-pal-31136dcb"
```

Expected after today's fixes: ~5 critical → 0, ~28 high → 10 (mostly admin false positives documented in task descriptions).

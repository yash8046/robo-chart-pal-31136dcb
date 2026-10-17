# Algo Insight — iOS (Capacitor)

The iOS app reuses 100% of the existing React/Vite codebase. Nothing about the
web app or the Android app changed; iOS is an additional Capacitor platform.

## Build

```bash
npm run ios:build   # vite build + cap sync ios
npm run ios:open    # opens ios/App/App.xcworkspace in Xcode (macOS only)
```

Dependencies are managed with **Swift Package Manager** (no CocoaPods).

> This repository's CI/sandbox is Linux, so the Xcode compile, simulator run,
> signing and archive steps **must** be done on a Mac. Everything that can be
> configured from the repo is already configured below.

## What is already configured

| Item | Where |
| --- | --- |
| Bundle ID `com.algo.insight` | `Algo Insight.xcodeproj` |
| Display name `Algo Insight` | `App/Info.plist` |
| Deployment target iOS 15.0 | `Algo Insight.xcodeproj` |
| Deep link scheme `com.algo.insight://` (OAuth callback, matches Android) | `App/Info.plist` |
| Push notifications background mode | `App/Info.plist` |
| Files-app access for CSV exports | `App/Info.plist` |
| `ITSAppUsesNonExemptEncryption = false` | `App/Info.plist` |
| Entitlements: APNs + Sign in with Apple | `App/App.entitlements` (wired via `CODE_SIGN_ENTITLEMENTS`) |
| StoreKit 2 bridge `AppleBillingPlugin.swift` | added to the App target's Sources phase |
| App icon + splash (black brand surface, no alpha) | `App/Assets.xcassets` |
| Safe areas, keyboard, status-bar theme sync | `src/lib/iosBootstrap.ts` + existing `env(safe-area-inset-*)` CSS |

No camera, microphone, photo-library, location or contacts permission is
declared, because the app uses none of those APIs (the only file feature is
CSV export via `@capacitor/filesystem`).

## Platform gating (Android-only features)

These are Android-only and now no-op on iOS instead of calling a missing plugin:

- AdMob: app-open, interstitial, rewarded, native ads (`src/lib/adService.ts`, `src/lib/nativeAdService.ts`)
- Google Play Billing (`src/lib/billingService.ts`) — iOS uses StoreKit 2 via `src/lib/appleBillingService.ts`
- `ThemePrefs` cold-start theme plugin (`src/lib/nativeTheme.ts`)
- `StatusBar.setOverlaysWebView` / `setBackgroundColor` (`src/main.tsx`)

## Remaining macOS / Apple-account steps

1. **`GoogleService-Info.plist` (REQUIRED for push, analytics and native Google sign-in)**
   In the Firebase console open the **same** project Android already uses,
   `algo-insight-1049f` (project number `824601819203`), then
   *Add app > iOS* with bundle ID **`com.algo.insight`** (it must match
   `PRODUCT_BUNDLE_IDENTIFIER` in `Algo Insight.xcodeproj` / `appId` in
   `capacitor.config.ts`). Download `GoogleService-Info.plist` and save it as:

   ```
   ios/App/App/GoogleService-Info.plist
   ```

   The Xcode project **already references it** in the App target's *Copy
   Bundle Resources* phase, so no drag-and-drop is needed — just place the file
   at that exact path and build. Do not rename it. It is public client config,
   not a secret. `AppDelegate.swift` calls `FirebaseApp.configure()` before the
   Capacitor bridge loads the `@capacitor-firebase/*` plugins. When the file is
   absent it registers a placeholder Firebase app instead, so the plugins'
   `FirebaseApp.configure()` in `load()` no longer raises the uncatchable
   exception that killed the app at launch (black screen). Firebase features
   stay disabled until the real plist is added.

   Push notifications on iOS additionally require `@capacitor-firebase/messaging`
   (already installed and wired into `ios/App/CapApp-SPM/Package.swift`): the
   server sends via FCM HTTP v1, which rejects the raw APNs token that
   `@capacitor/push-notifications` returns, so `src/lib/pushNotifications.ts`
   exchanges it for an FCM token before saving. Run `npx cap sync ios` after
   pulling so the new plugin is registered.

2. **Google Sign-In URL scheme (REQUIRED for in-app Google login)** — open
   `GoogleService-Info.plist`, copy the `REVERSED_CLIENT_ID` value, and add it as
   a second `CFBundleURLTypes` entry in `App/Info.plist` (a comment marks the
   exact spot). Without it the native Google sheet cannot return into the app
   and sign-in falls back to the system browser.
3. **Signing** — select your team in *Signing & Capabilities*; Xcode will pick
   up `App.entitlements` automatically.
3. **Capabilities** — confirm *Push Notifications*, *Sign in with Apple* and
   *In-App Purchase* appear in the target (entitlements already declare the
   first two; In-App Purchase needs no entitlement file entry).
4. **APNs key** — upload the `.p8` auth key to Firebase Cloud Messaging.
5. **App Store Connect** — create the in-app purchase products with the same
   product IDs used by `src/lib/appleBillingService.ts`, and point *App Store
   Server Notifications V2* at the backend endpoint.
6. **Versioning** — keep `MARKETING_VERSION` / `CURRENT_PROJECT_VERSION` in
   step with the Android `versionName` / `versionCode`.
7. **Device QA** — run the full flow (auth, charts, sheets, notifications,
   purchase sandbox, landscape charts, notch + home-indicator insets) on a
   real device; that cannot be simulated from this repo.

## Troubleshooting: "Missing package product 'CapApp-SPM'"

This is an SPM resolution failure in Xcode, not a code bug. `ios/App/CapApp-SPM`
is a *local* Swift package whose dependencies point at `node_modules/@capacitor*`,
so it cannot resolve if node_modules is missing or the SPM cache is stale.

On your Mac, from the repo root:

```bash
npm install                       # node_modules must exist — SPM reads plugin paths from it
npm run build
npx cap sync ios
npm run ios:reset                 # nukes stale SPM/DerivedData caches, reinstalls, re-syncs
npx cap open ios
```

Then in Xcode: File > Packages > Reset Package Caches, and
File > Packages > Resolve Package Versions. Open `ios/App/Algo Insight.xcodeproj`
(there is no `.xcworkspace` — this project uses SPM, not CocoaPods).

If it still fails, check Xcode's Report navigator for the *first* failing
dependency; a single missing `node_modules/<plugin>` folder makes the whole
`CapApp-SPM` product disappear.

## Troubleshooting: "Failed to resolve dependencies ... apple-sign-in depends on capacitor-swift-pm 7.x"

`@capacitor-community/apple-sign-in@7.1.0` pins `capacitor-swift-pm` to `from: "7.0.0"`
(i.e. `<8.0.0`), which conflicts with the Capacitor 8 plugins. There is no v8 release
of that plugin yet, so `scripts/patch-apple-signin-spm.mjs` widens the range to
`7.0.0..<9.0.0`. It runs automatically on `postinstall` and on `npm run ios:sync` /
`ios:build` / `ios:reset`.

If Xcode still shows the old error after `npm install`:

```bash
npm run ios:reset
```

then in Xcode: File > Packages > Reset Package Caches, then Resolve Package Versions.


## iOS ads, login and cold start (added)

- `AdsBootstrap.swift` initialises Google Mobile Ads once, off the launch path.
- `AppOpenAdPlugin.swift` / `NativeAdPlugin.swift` mirror the Android managers.
- `StartupWatchdogPlugin.swift` logs `[Startup]` phases and reloads the WebView
  once if JS never reports first paint (cold-start blank screen recovery).
- Google login uses the native GoogleSignIn SDK via
  `@capacitor-firebase/authentication`; the browser flow is only a fallback.
- GoogleMobileAds is wired as a remote Swift package in `Algo Insight.xcodeproj`.

# iOS native setup (Apple Sign In + Apple Pay / StoreKit billing)

The web + backend side is fully implemented. These steps are the only ones that
must run on a Mac with Xcode, because the `ios/` Xcode project does not exist in
this repo yet.

## 1. Generate the iOS project

```bash
npm run build
npx cap add ios
npx cap sync ios
```

## 2. Add the StoreKit bridge

Copy `ios-native/AppleBillingPlugin.swift` into `ios/App/App/` and add it to the
App target in Xcode. Nothing else is needed — Capacitor auto-registers plugins
that conform to `CAPBridgedPlugin`.

## 3. Xcode capabilities

In `ios/App/Algo Insight.xcodeproj` → Signing & Capabilities, add:

- **Sign in with Apple**
- **In-App Purchase**

Bundle identifier must be `com.algo.insight` (matches `APPLE_BUNDLE_ID` and the
`clientId` used by native Sign in with Apple).

## 4. App Store Connect

Create these products with IDs identical to the Play SKUs (the backend maps them
by the same canonical ids):

- Consumables: the credit top-up packs
- Auto-renewable subscriptions: monthly + yearly plans

Then, under **App Information → App Store Server Notifications**, set the
**Version 2** production and sandbox URL to:

```
https://<project>.functions.supabase.co/apple-notifications
```

## 5. Backend secrets

Required by `verify-apple-purchase`, `apple-notifications` and
`reconcile-apple-subscriptions`:

| Secret | Where to get it |
| --- | --- |
| `APPLE_ISSUER_ID` | App Store Connect → Users and Access → Integrations → App Store Connect API |
| `APPLE_KEY_ID` | Key ID of the In-App Purchase API key |
| `APPLE_PRIVATE_KEY` | Contents of the downloaded `.p8` file |
| `APPLE_BUNDLE_ID` | `com.algo.insight` |

## 6. Sign in with Apple

Apple sign-in is enabled on the backend with managed credentials, so no Apple
Developer configuration is required for the web flow. For the native iOS flow,
the **Sign in with Apple** capability from step 3 is enough — the app exchanges
Apple's identity token directly, with a raw/hashed nonce pair.

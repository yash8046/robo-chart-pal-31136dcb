# Apple (iOS) setup checklist — Algo Insight

Bundle ID: `com.algo.insight`

---

## 1. App icon — FIXED in code
`ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png` was rebuilt so the
logo fills 86% of the 1024x1024 canvas and is optically centred (it previously sat at
~79% and was 19px off-centre vertically). The single universal 1024 entry is the modern
Xcode format and is auto-downscaled for every iPhone and iPad slot — no other files needed.
No stretching or cropping of the mark was applied.

Nothing for you to do here.

---

## 2. Sign in with Apple

### What is already implemented (native, no browser)
- `@capacitor-community/apple-sign-in` → `ASAuthorizationController` (native sheet).
- Raw nonce generated in-app, SHA-256 hash sent to Apple, raw value sent to the backend
  (`supabase.auth.signInWithIdToken({ provider: 'apple' })`) — same backend/account path
  as Android Google sign-in, so accounts stay unified.
- First-login-only name is captured and written to user metadata.
- `com.apple.developer.applesignin` entitlement is present in `App.entitlements`.
- Private-relay emails work unchanged (they arrive as the account email; nothing hardcoded).
- Cancellation (ASAuthorizationError 1000/1001) is handled silently.

### What YOU must configure (this is the cause of "unauthorized audience")
For **native** Apple sign-in the identity token's audience is the **bundle ID**, not a
Service ID. So the backend must accept `com.algo.insight` as an authorized client.

1. **Apple Developer → Certificates, Identifiers & Profiles → Identifiers → App IDs**
   - Open `com.algo.insight`, tick **Sign In with Apple**, Save.
2. **Apple Team ID** — Apple Developer → Membership details (top-right, 10 characters).
3. **Backend (Cloud → Users → Auth settings → Sign in methods → Apple)**
   - Add `com.algo.insight` to the **Authorized Client IDs** list. Required for native.
4. Only if you also want Apple sign-in on the **website**:
   - **Service ID**: Identifiers → `+` → Services IDs (e.g. `com.algo.insight.web`),
     enable Sign In with Apple → Configure → domain `algoinsight.in` +
     return URL = the backend auth callback URL.
   - **Key ID + .p8**: Keys → `+` → enable Sign In with Apple → download the `.p8` once.
   - These go into the backend auth settings **only** — never into the iOS app.

Not needed: Firebase config for Apple (Apple is not routed through Firebase here),
redirect URI for native, separate `iss` value.

---

## 3. Apple In-App Purchases (StoreKit 2)

### What is already implemented
- `ios/App/App/AppleBillingPlugin.swift` — StoreKit 2 bridge (products, native payment
  sheet, `Transaction.updates`, unfinished transactions, current entitlements,
  manage-subscriptions sheet). Registered in the Xcode project.
- Every purchase carries `appAccountToken` = your backend user id, so purchases are
  bound to the account and stay in sync with Android.
- Transactions are only `finish()`ed after the backend confirms crediting; anything
  unverified is retried every 30s and on app start, plus a daily silent restore.
- Server verification: `verify-apple-purchase` + `_shared/apple-payments.ts` re-fetches
  the transaction from Apple's App Store Server API, verifies the JWS signature, bundle
  id, revocation and expiry, then credits through the idempotent RPC.
- `apple-notifications` (App Store Server Notifications V2) and
  `reconcile-apple-subscriptions` already exist.

### Bugs fixed in this pass
- The Swift plugin returned `price`/`priceAmountMicros` while the app expected
  `displayPrice`/`price`/`type`/`subscriptionPeriod` → **prices never rendered** on iOS.
  Payload keys now match, including intro offers and ISO periods.
- Transaction dates were ISO strings under `expiryDate`, app expected epoch ms under
  `expirationDate` → subscription expiry was always undefined. Fixed.
- Ask-to-Buy / SCA pending purchases returned no transaction id and were silently
  dropped. They now surface a "awaiting approval" state and are picked up by the
  unfinished-transaction sweep.
- Deleted the stale duplicate `ios-native/AppleBillingPlugin.swift` (older contract,
  no `isAvailable`) so only one file can ever be copied into Xcode.

### Products to create in App Store Connect
Use the **same IDs as Android** — the backend maps them already, so no new IDs.

Consumables (credit packs):
- `credits_25` (25 credits)
- `credits_60` (60 credits)
- `credits_150` (150 credits)

Auto-renewable subscriptions (one subscription group, e.g. "Algo Insight Plans"):
- `algo_99` (monthly, Starter+), `algo_99_yearly`
- `algo_299` (monthly, Trader), `algo_299_yearly`
- `algo_499` (monthly, Pro), `algo_499_yearly`

Put the monthly + yearly variants of each tier in the same group at different levels so
upgrades/downgrades behave correctly. No subscription group ID is needed in code.

### Backend secrets you must provide (currently MISSING — billing cannot verify without them)
| Secret | Where to get it |
|---|---|
| `APPLE_BUNDLE_ID` | `com.algo.insight` |
| `APPLE_ISSUER_ID` | App Store Connect → Users and Access → Integrations → App Store Connect API → Issuer ID (UUID, shown once at the top) |
| `APPLE_KEY_ID` | Same page → generate an **In-App Purchase** (or Admin) API key → Key ID column |
| `APPLE_PRIVATE_KEY` | The `.p8` file downloaded with that key — paste the full contents including `-----BEGIN PRIVATE KEY-----`. Downloadable **once**. Stays server-side only. |

### App Store Connect prerequisites
- Paid Applications agreement **active**, plus tax and banking details completed —
  products stay in "Missing Metadata"/won't load in sandbox until this is done.
- Each product: reference name, price tier, localization, review screenshot.
- App Store Server Notifications V2 URL → point Production and Sandbox to the
  `apple-notifications` function URL.
- Create a Sandbox tester (Users and Access → Sandbox) for testing.

### Testing
- Sandbox purchases only work on a real device signed into a Sandbox Apple ID
  (Settings → Developer → Sandbox Apple Account), not the Simulator.
- Optionally add a StoreKit configuration file in Xcode for offline local testing.

---

## 4. Build
```
npm run ios:build && npm run ios:open
```

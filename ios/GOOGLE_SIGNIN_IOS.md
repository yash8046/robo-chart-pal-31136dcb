# iOS Google Sign-In — why it crashed and what you must add

## Cause
`ios/App/App/` has **no `GoogleService-Info.plist`**, and `Info.plist` has **no
reversed-client-id URL scheme**. The native Google/Firebase SDKs raise an
Objective-C exception when either is missing — that is an instant crash the
JavaScript cannot catch.

## Fixed in code
`src/lib/capacitorAuth.ts` asks the native side
(`StartupTrace.googleSignInConfigured()`, implemented in
`StartupWatchdogPlugin.swift`) whether the plist bundle ID, iOS client ID and
exact reversed-client-id scheme all match. If not, it never touches the native
SDK and shows a configuration error. It does not send iOS users through the
hosted website OAuth flow.

## What you must add for the fully native (in-app sheet) flow
1. Firebase console → project **algo-insight-1049f** → Project settings → Your apps
   → **Add app → iOS** → bundle ID `com.algo.insight`.
2. Download **`GoogleService-Info.plist`** and drag it into Xcode under
   `App/App/` with "Copy items if needed" and the **App** target ticked.
3. Run `npm run ios:build`. The iOS sync script validates the bundle ID and
   automatically adds the plist's exact **`REVERSED_CLIENT_ID`** to `Info.plist`.
4. Rebuild. The app now uses Google's native account sheet. The iOS client ID
   owns the native callback URL scheme, while the existing web OAuth client is
   requested as the ID-token audience accepted by the same backend as Android.

The repeatable `patch-ios-google-audience.mjs` sync patch preserves that split
after dependency reinstalls. Android's existing sign-in client is unchanged.

## Nonce
The installed bridge is `@capacitor-firebase/authentication` 8.2.0, which
depends on GoogleSignIn-iOS 9 or newer. Its stock Google handler does not create
or pass a nonce. GoogleSignIn-iOS 9's custom-nonce overload forwards the value
to the OIDC request; it does not perform Algo Insight's required SHA-256 step.

The repeatable native patch now owns one nonce pair for each iOS sign-in:

1. Generate one random raw nonce before the Google request.
2. Calculate the lowercase hexadecimal SHA-256 of that raw nonce exactly once.
3. Pass only the hash to GoogleSignIn's `nonce:` parameter.
4. Google places that hash in the returned ID token's `nonce` claim.
5. Return the original raw nonce with the Capacitor credential.
6. Pass that exact raw nonce to `supabase.auth.signInWithIdToken()`.

Supabase hashes the raw value once and compares it with the ID-token claim.
No nonce is regenerated after the callback, no hashed value is sent to
Supabase, and nonce validation remains enabled. Apple Sign-In and Android are
untouched.

## Audience
The ID token's `aud` is the **iOS** OAuth client
`824601819203-u7dn5mlj0htjvrorb0ao2iuk8jmrln57.apps.googleusercontent.com`.
That client ID must be listed as an authorized/allowed client ID for the Google
provider in the Cloud authentication settings, otherwise sign-in fails with
"Unacceptable audience in id_token".

Note: `GoogleService-Info.plist` is also what Firebase **push notifications and
analytics** need on iOS — they are inactive until it is added.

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
No nonce is injected into the iOS Google flow. GoogleSignIn hands back
`user.idToken`, which can come from its refreshed-token cache and then carries
no `nonce` claim; sending a raw nonce with such a token causes
"Passed nonce and nonce in id_token should either both exist or not".
Google's native SDK exchange has no browser redirect, so the nonce is optional
there. Apple Sign-In (raw + SHA-256 nonce) and Android (Credential Manager
nonce) are untouched.

## Audience
The ID token's `aud` is the **iOS** OAuth client
`824601819203-u7dn5mlj0htjvrorb0ao2iuk8jmrln57.apps.googleusercontent.com`.
That client ID must be listed as an authorized/allowed client ID for the Google
provider in the Cloud authentication settings, otherwise sign-in fails with
"Unacceptable audience in id_token".

Note: `GoogleService-Info.plist` is also what Firebase **push notifications and
analytics** need on iOS — they are inactive until it is added.

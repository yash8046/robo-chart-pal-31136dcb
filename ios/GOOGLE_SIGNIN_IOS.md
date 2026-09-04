# iOS Google Sign-In — why it crashed and what you must add

## Cause
`ios/App/App/` has **no `GoogleService-Info.plist`**, and `Info.plist` has **no
reversed-client-id URL scheme**. The native Google/Firebase SDKs raise an
Objective-C exception when either is missing — that is an instant crash the
JavaScript cannot catch.

## Fixed in code
`src/lib/capacitorAuth.ts` now asks the native side
(`StartupTrace.googleSignInConfigured()`, implemented in
`StartupWatchdogPlugin.swift`) whether **both** the plist and the URL scheme are
present. If not, it never touches the native SDK and uses the in-app browser
OAuth flow that returns through `com.algo.insight://auth/callback`. So sign-in
works instead of crashing, even before you complete the steps below.

## What you must add for the fully native (in-app sheet) flow
1. Firebase console → project **algo-insight-1049f** → Project settings → Your apps
   → **Add app → iOS** → bundle ID `com.algo.insight`.
2. Download **`GoogleService-Info.plist`** and drag it into Xcode under
   `App/App/` with "Copy items if needed" and the **App** target ticked.
3. Open that plist, copy the **`REVERSED_CLIENT_ID`** value
   (`com.googleusercontent.apps.NNNNN-xxxx`) and add it to `Info.plist` as a
   second `CFBundleURLTypes` entry:
   ```xml
   <dict>
     <key>CFBundleURLName</key><string>google-signin</string>
     <key>CFBundleTypeRole</key><string>Editor</string>
     <key>CFBundleURLSchemes</key>
     <array><string>com.googleusercontent.apps.PASTE-YOURS</string></array>
   </dict>
   ```
4. Rebuild. The app now uses Apple/Google's native account sheet; nothing else
   changes because the ID token is exchanged with the same backend as Android.

Note: `GoogleService-Info.plist` is also what Firebase **push notifications and
analytics** need on iOS — they are inactive until it is added.

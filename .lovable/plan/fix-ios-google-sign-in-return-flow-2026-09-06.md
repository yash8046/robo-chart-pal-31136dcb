# Fix iOS Google Sign-In return flow

## What is causing the problem
- The iOS app target references `GoogleService-Info.plist`, but that file is absent from the project.
- `Info.plist` also lacks the Google iOS reversed-client-ID URL scheme.
- The app therefore deliberately rejects the native Google SDK path and falls back to browser OAuth. That fallback is the competing website-based flow the user is seeing.

## Implementation
1. Add the supplied iOS `GoogleService-Info.plist` to the existing Xcode target and verify its bundle ID is exactly `com.algo.insight`.
2. Read its `CLIENT_ID` and `REVERSED_CLIENT_ID`; add the exact reversed client ID as an iOS URL scheme in `Info.plist` while retaining `com.algo.insight` for the app's other deep links.
3. Make iOS Google login native-only through the existing Firebase Authentication/Google Sign-In plugin, then exchange Google's ID token with the existing backend client so the normal persisted session and auth state remain unchanged.
4. Remove the iOS website OAuth fallback that can strand users in the browser. Return a clear configuration error instead of silently switching authentication systems.
5. Ensure `AppDelegate` forwards Google callback URLs through Capacitor's delegate proxy, and strengthen the iOS readiness check so the bundled plist, bundle ID, client ID, and matching URL scheme must agree.
6. Leave the Android `GoogleAuthPlugin`, Android OAuth client, manifest, and working token exchange untouched.

## Verification
- Run focused auth tests/type checks available in the project.
- Verify the web sign-in path remains Lovable managed, Android remains on its current native plugin, and iOS selects only the native SDK path.
- Confirm the final iOS callback scheme and report every changed file.

## Technical details
- iOS flow: Google native SDK → iOS reversed-client-ID callback → returned Google ID token → existing backend `signInWithIdToken` → persisted session.
- This does not add a second auth system; it removes the browser fallback from iOS and preserves the existing backend session layer.

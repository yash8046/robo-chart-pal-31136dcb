# iOS Universal Links — deployment checklist

Replaces the raw custom-URL scheme (`com.algo.insight://`) with https links that
open the installed iOS app. Resolves BOTH-UNSAFE-DEEPLINK in the pre-submission
audit (Apple rejects raw URL schemes that any other app can hijack).

## What's in the repo

- `ios/App/App/App.entitlements` → `com.apple.developer.associated-domains` adds
  `applinks:algoinsight.in` and `applinks:www.algoinsight.in`.
- `public/.well-known/apple-app-site-association` → AASA file that tells iOS
  which URL patterns the app owns.

## What YOU need to do before shipping

### 1. Replace the team ID placeholder in the AASA file

Open `public/.well-known/apple-app-site-association` and replace `A2PT25XN6Y`
with your actual Apple Developer Team ID (10 chars, visible at
https://developer.apple.com/account → Membership). The format is `TEAMID.BUNDLEID`.

### 2. Host the file at the exact path with the correct headers

```
https://algoinsight.in/.well-known/apple-app-site-association
```

Requirements:
- Served over HTTPS (not HTTP). No redirects allowed.
- `Content-Type: application/json` (NOT `application/pkcs7-mime` — that's the
  old pre-iOS 9 format).
- No file extension. Just `apple-app-site-association`.
- Reachable without auth. Must return 200.

On Vite/Vercel/Netlify hosting the `public/.well-known/` directory is served
as static files automatically.

On a custom server (nginx), add:
```
location = /.well-known/apple-app-site-association {
    default_type application/json;
    add_header Cache-Control "public, max-age=3600";
}
```

### 3. Verify with Apple's tester

After deploying, paste the URL into:
https://branch.io/resources/aasa-validator/

(Apple's own validator is at https://search.developer.apple.com/appsearch-validation-tool/
but Branch's is more forgiving and flags common header mistakes.)

### 4. Build and test on a device

Universal Links don't work in the simulator. On a real device:
1. Fresh install the app once (so iOS fetches the AASA).
2. Tap a `https://algoinsight.in/stock/RELIANCE` link in Mail or Messages.
3. The app should open directly to that stock. If Safari opens instead, the
   AASA didn't load — check the file again and reinstall.

## Why we kept the custom scheme too

`com.algo.insight://` is still declared in `Info.plist` for:
- The Apple Sign-In PKCE callback (requires a custom scheme by design).
- The web-only `ShareRedirectPage` fallback for users without the app installed.
- Legacy deep links from older Android installs.

Those stay behind the Universal Links as a fallback, not the primary path.

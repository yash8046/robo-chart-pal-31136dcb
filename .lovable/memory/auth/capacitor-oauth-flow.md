---
name: Capacitor OAuth Flow
description: Google OAuth uses system browser + deep link (com.algo.insight://auth/callback) in Capacitor, Lovable Cloud managed on web
type: feature
---
- Web: Uses `lovable.auth.signInWithOAuth("google")` via Lovable Cloud managed OAuth
- Capacitor Android: Uses `supabase.auth.signInWithOAuth` with `skipBrowserRedirect: true`, opens system browser via `@capacitor/browser`, redirects back via deep link `com.algo.insight://auth/callback`
- Deep link listener in `src/lib/capacitorAuth.ts` extracts tokens from URL fragment and calls `supabase.auth.setSession()`
- HashRouter is used (not BrowserRouter) for Capacitor WebView compatibility
- Vite `base: './'` ensures assets load correctly in WebView
- Android requires intent-filter in AndroidManifest.xml for `com.algo.insight://` scheme

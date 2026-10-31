# Project Architecture Rules

- F&O replay uses a shared deterministic engine and isolated owned sessions; authenticated fno-replay prices actions from server-validated historical datasets and commits with version checks, never client prices or ordinary portfolio writes. Only cached completed source bars feed chart, chains, indicators and fills; datasets carry source/permission/version evidence.
- Live F&O snapshots use a separately mounted read-only workspace and authenticated fno-live endpoint with bounded public requests and cached failures; live quotes never enter historical replay bars or trading accounting, preventing time mixing and request storms.
- F&O provider outages return a typed unavailable state rather than HTTP server errors or empty successful quotes; auth, validation and internal failures retain error statuses so unavailable market data cannot trigger preview runtime errors or masquerade as live delivery.
- Charts F&O mode mounts the same replay workspace and chart as the F&O routes, while stock/crypto mode remains separately mounted; this prevents live-market effects and divergent replay accounting. Replay glass styling is scoped and native blur-free to avoid candle-driven WebView repaints.

- AI model settings and the admin catalogue share a pure modelPolicy module; MODEL_ lookups enforce its selected model before saved/environment overrides, preventing stale settings from silently changing providers while preserving other API settings.

- Google Play renewal revenue is recorded separately from token-level purchases, keyed by the full store-confirmed successful order ID; derive cycle dates only from prior Google expiry evidence, retain INR provider price and test flags, and never grant credits or rewrite original purchase dates for reporting.

- App Open loads require a foreground, signed-in, enabled placement; failed loads back off until another eligible lifecycle request rather than retrying in the background, reducing unused native requests without changing consent or entitlement gates.

- Banner eligibility subscribes to onboarding changes directly; native attachment must confirm shown=true, and failed attachments release their loaded token, so silent failures cannot masquerade as displayed ads or leak views.

- Stocks owns watchlist membership/cache/quote hydration outside tabs; Watchlist is presentation-only so Explore movers load independently.

- Same-account auth revalidation never re-enters boot loading; bounded, permission-independent, freshness-limited public detail/history caches preserve mounted UI without sharing private account state.

- Android uses AGP 9 with a checksum-pinned Gradle 9.1 wrapper and root buildscript AGP alignment so Capacitor sync cannot restore an older effective plugin; retain release shrinking/signing and transitional builtInKotlin/newDsl opt-outs until installed plugins migrate, and require actual release/device validation before claiming compatibility or optimization improvements.
- Install/sync runs guarded AdMob/Apple optimized-default and version/hash-pinned Capacitor R8 patches. Capacitor retains third-party members and app non-private/annotated runtime surfaces; only audited unannotated private app internals may shrink/rename. Measure comparable releases and verify bridge identifiers before widening permissions; never rely on manual dependency edits.

- Read subdirectory AGENTS.md before edits (src/ and supabase/functions/).
- Public website education stays on retained routes; offline editorial checks flag evidence gaps and similarity without certifying facts or authorship, so content repair cannot silently restore retired bulk pages or enter native bundles.
- Android sync must rebuild with the native build flag, and native boot must compile out the public SEO shell; otherwise web prerender output and website-only chunks can enter the install bundle.
- Native splash auto-hide stays disabled; React releases the native shield only after its matching splash surface paints, preventing cold-start flashes.
- Android launch themes use the explicit brand splash drawable (never implicit launcher-icon fallback) and resolve the saved app theme before creation, so launch artwork and background follow the same theme as React.
- Google Play paid access and monthly refills derive only from Google-confirmed purchase expiry (verified_at + expires_at); unverified purchases stay pending and grant nothing, preventing stored dates from acting as proof of renewal.
- Banner lifecycle has no timed off-windows; full-screen ads hide, never destroy banners. Eligible banners load once their anchor has width (native cards stay viewport-lazy), open their SDK-adaptive slot after loading, and show only after a non-zero layout commits, preventing gaps and flicker. Section banners use unique market/section placement IDs and mount only with available section data, preventing duplicate requests and ads above absent lists.
- Paper-trade money moves (market buys/sells/closes, order fills, crypto orders, SIP sells, cash rewards, starting balance) go through the `paper-trade` function or narrow server RPCs that set prices themselves; the app never sends trade prices or writes balances/positions/trades, because client prices and direct writes allowed fake fills and negative cash.
- Android Apple sign-in starts PKCE from the installed app (verifier stays on-device), returns via the allow-listed https bridge (/auth/callback?native=1), which forwards only the one-time code through an intent:// link for the app to exchange; tokens never travel in deep links and the custom scheme is never a redirectTo (not allow-listed, falls back to the website root).
- Privileged SECURITY DEFINER database functions (payments, entitlements, credits, bans, abuse signals, rate limits, cron/cleanup) revoke EXECUTE from PUBLIC/anon/authenticated and grant only service_role; RLS helper functions stay callable, because PostgREST exposes every public function to the anon key and these were callable by anyone.
- Signed-in display currency comes only from the profile's account region, re-applied on every cold start and resume (src/lib/accountCurrency.ts); market tabs, US instruments and saved values never change it, because page-scoped syncing let India accounts drift to $.
- Notification taps (push and in-app inbox) resolve their target through src/lib/deepLink.ts (accepts url or deep_link, normalizes old hash links), and per-asset alerts link to the named stock/coin, because the inbox only read `url` and mover alerts linked to generic pages.
- App Open ads are gated natively by a persisted signed-in flag (default false) that JS sets only when a session exists and onboarding is complete, because the native manager shows ads before JS boots.
- Email sign-up goes through the request-signup function (server-created unverified account + own verify page, Resend delivery), never supabase.auth.signUp, because the default sender bypassed our email system.
- Onboarding fails closed (retry, never "completed" on error); paper-trade requires onboarding_completed because older builds skipped the wizard.
- package-lock.json must stay in sync with package.json (regenerate with npm install --package-lock-only after bun dependency changes), because Xcode Cloud's ci_post_clone runs npm ci and a stale lock left every Capacitor plugin missing.
- The Xcode project stays ios/App/App.xcodeproj with target/product/scheme "App" (identical to the last passing Xcode Cloud build); only the display name is "Algo Insight" (INFOPLIST_KEY_CFBundleDisplayName). Never rename/symlink it: @capacitor/cli hardcodes App.xcodeproj and the Xcode Cloud workflow is bound to -project App.xcodeproj -scheme App; renames broke cap sync and crashed xcodebuild (exit 133).

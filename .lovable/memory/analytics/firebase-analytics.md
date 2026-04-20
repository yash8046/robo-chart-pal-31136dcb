---
name: Firebase Analytics
description: Unified analytics for web (Firebase JS SDK) and native Android (Capacitor plugin). Auto page-views + user_id binding.
type: feature
---
- Module: `src/lib/analytics.ts` exports `initAnalytics`, `logEvent`, `logScreenView`, `setAnalyticsUserId`, `setAnalyticsUserProperty`.
- Native uses `@capacitor-firebase/analytics` (registered in `android/app/src/main/assets/capacitor.plugins.json`); web uses lazy `firebase/analytics`.
- Init: `initAnalytics()` called once from `src/main.tsx` (non-blocking, never crashes).
- Page views: `useAnalyticsPageViews` hook fires `screen_view` on every route change inside `StatusBarGuard` in `App.tsx`.
- User ID: `AuthContext` calls `setAnalyticsUserId(uid)` on SIGNED_IN and `null` on SIGNED_OUT.
- Firebase config reused from `src/lib/firebaseClient.ts` (same project as FCM). `google-services.json` already in `android/app/`.
- All calls are wrapped in try/catch — analytics failures must never break the app.

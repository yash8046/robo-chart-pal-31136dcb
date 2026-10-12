# 01 — System Architecture

## Components
```text
 Android app (Capacitor)   iOS app (Capacitor)   Web (algoinsight.in)   SEO shell (prerendered)
          \                    |                     /                    /
           +------ same React bundle (HashRouter) ---+--------------------
                               |
             supabase-js (anon key + user JWT)            Firebase (FCM push, Analytics)
                               |                          AdMob (native ads)
            +------------------+-------------------+
            |                  |                   |
      Postgres (RLS)     Edge Functions (Deno)   Auth (email, Google, Apple)
            |                  |
        pg_cron  --pg_net-->  scheduler-only functions (cronGuard)
                               |
  External: Yahoo Finance, Binance, Lovable AI Gateway (Gemini), Razorpay,
            Google Play Developer API, Apple App Store Server API, Resend, FCM
```
All items [REPO]; cron → function wiring [LIVE].

## Client
- Entry `src/main.tsx`, routes in `src/App.tsx`, HashRouter for WebView compatibility.
- State: Zustand-style stores in `src/stores/` (`cryptoStore`, `liveMarketStore`, `updateStore`), React contexts in `src/contexts/` (Auth, Gamification, Connectivity).
- Trading from the client calls `src/lib/paperTradeApi.ts` → `paper-trade` function; the server sets prices.
- Native-only code is gated by `Capacitor.isNativePlatform()` / `getPlatform()` (`src/lib/isNative.ts`).

## Backend
- **Edge Functions** (`supabase/functions/*`, 68). `verify_jwt=false` is common; auth is done in code via `_shared/auth/authGuard.ts`, `_shared/edgeGuard.ts`, or `_shared/auth/cronGuard.ts` (13 scheduler-only functions).
- **Database**: ~97 public tables, ~212 functions, enum `app_role`. Money-moving logic in `SECURITY DEFINER` RPCs (`pt_market_sell`, `process_google_play_payment`, `consume_credits_v2`, …).
- **Scheduling**: 41 pg_cron jobs [LIVE] — SQL maintenance (cleanup, credit allocation, plan expiry) and HTTP calls to functions (orders every 5 min, notifications, reconcilers, billing inbox every 5 min, account purge daily).

## Key flows (detail in Batch 3 docs)
| Flow | Path |
|---|---|
| Paper trade | app → `paper-trade` → live price (Yahoo/Binance) → `pt_*` RPC (row-locked balance) |
| Limit/bracket fills | cron → `execute-limit-orders` → RPCs |
| SIP | cron → `sip-cron` → `send-sip-*` → `send-transactional-email` → Resend |
| Payments | Razorpay / Google Play / Apple → verify/webhook functions → `billing_provider_events` inbox → `process-billing-events` → `process_google_play_payment`; hourly reconcilers |
| Push | notify-* jobs → keyset-paged RPCs → `send-push` batch → FCM; tracked in `push_alerts`/`push_deliveries` |
| Email | `send-transactional-email` (claims in `email_dispatches`) and `request-password-reset` → Resend connector |
| Auth | Supabase Auth; Apple on Android via PKCE + `https://algoinsight.in/auth/callback?native=1` bridge |

## Environments
One Lovable Cloud instance serves preview and production [LIVE]. No staging database. Native builds are produced locally (`npm run android:sync`, `npm run ios:build`); Xcode Cloud hook in `ci_scripts/`. No GitHub Actions workflows in repo [REPO].

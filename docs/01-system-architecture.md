# 01 — System Architecture

> Written in October 2026 and corrected in December 2026. Current overview: [ARCHITECTURE.md](../ARCHITECTURE.md).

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
- **Edge Functions** (`supabase/functions/*`, 87). `verify_jwt=false` is common; auth is done in code via `_shared/edgeGuard.ts` (users), `_shared/auth/adminCaller.ts` (staff), `_shared/payments/razorpayHttp.ts` (website payments) or `_shared/auth/cronGuard.ts` (scheduler).
- **Database**: 125 public tables, 263 functions, enum `app_role`. Money-moving logic in `SECURITY DEFINER` RPCs (`pt_market_sell`, `process_google_play_payment`, `consume_credits_v2`, …).
- **Scheduling**: 43 pg_cron jobs [LIVE] — SQL maintenance (cleanup, credit allocation, plan expiry) and HTTP calls to functions (orders every 5 min, notifications, reconcilers, billing inbox every 5 min, account purge daily).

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
Two live backends since December 2026: the own Supabase project (current app builds) and Lovable Cloud (published website, older apps), see [ARCHITECTURE.md](../ARCHITECTURE.md#two-backends). No staging database. Native builds are produced locally (`npm run android:sync`, `npm run ios:build`); Xcode Cloud hook in `ci_scripts/`. No GitHub Actions workflows in repo [REPO].

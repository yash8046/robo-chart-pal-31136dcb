# 14 — Deployment and Operations

## 1. What deploys how [REPO]

| Part | How it goes live | Automatic? |
|---|---|---|
| Edge Functions (`supabase/functions/*`) | Deployed by the Lovable agent on change | Yes, immediately |
| Database changes | Drizzle migration tool (agent) — see doc 05 | Yes, on apply |
| Website (algoinsight.in, www) | Lovable **Publish** | **No** — needs Publish click |
| Android app | `npm run build:native` → `npm run android:sync` → Android Studio release AAB → Play Console | No |
| iOS app | `npm run ios:build` → Xcode / Xcode Cloud (`ci_scripts/ci_post_clone.sh`) → App Store | No |

Publishing the website does **not** update installed apps; native apps bundle their own `dist` (`capacitor.config.ts`, `webDir: dist`).

## 2. Versions [REPO]
- `package.json` 5.7.0; Android `versionCode 57`, `versionName "5.7"`.
- Store state of 5.7 [UNVERIFIED].
- Forced-update gate: `app_releases.minimum_supported_build` (checked by `useUpdateCheck`). Set to 57 only after 5.7 is live in both stores; then apply `docs/pending-lock-direct-trade-writes.sql`.

## 3. Build scripts [REPO]
- `prebuild`/`predev`: `scripts/generate-sitemap.ts`; `postbuild`: `scripts/prerender-seo.ts`.
- `android:sync` also runs `ensure-admob-android.mjs` (re-injects AdMob App ID).
- `ios:sync` runs Google sign-in config + Apple sign-in SPM + Google audience patches; `postinstall` repeats the patches.

## 4. Pending releases (as of 2026-10-12)
1. Publish website — needed for Android Apple callback page and `/email-signature-logo.png` (prod 404).
2. Build and ship 5.7 (Android + iOS).
3. Real-device Android Apple test.
4. Set minimum_supported_build = 57, then the direct-write lock.

## 5. Daily operations
Run the health checks in doc 04 §health: negative cash, stuck `email_dispatches` (pending/unknown > 1 h), failed `notification_job_runs`, `billing_provider_events` with attempts ≥ 12, pending Google Play purchases (KI-11).

## 6. Secrets in use (names only) [REPO]
RESEND_API_KEY, LOVABLE_API_KEY (AI gateway), cron secret via `public.get_cron_secret()`, BILLING_EVENTS_WORKER_SECRET, RETRY_PENDING_PURCHASES_SECRET, Razorpay key/secret/webhook secret, Google Play service account, Apple shared credentials, FCM service account. Exact current list: check Cloud secrets [UNVERIFIED in this batch].

## 7. Incident quick actions
| Symptom | First check |
|---|---|
| No emails | `email_send_log` errors; Resend key valid; domain verified |
| No pushes | `notification_job_runs` failed rows; send-push logs |
| Trades failing 503 | Yahoo/Binance price fetch in paper-trade logs |
| Payments not activating | `billing_provider_events` attempts, reconciler logs |
| Cron silent | `cron.job_run_details` via schedule tools; x-cron-secret header present |

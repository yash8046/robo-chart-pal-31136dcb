# 14 — Deployment and Operations

## 1. What deploys how [REPO]

| Part | How it goes live | Automatic? |
|---|---|---|
| Edge Functions (`supabase/functions/*`) | Own project: Supabase CLI. Lovable Cloud: Lovable agent. See [Two backends](../ARCHITECTURE.md#two-backends) | No: a push to GitHub alone does not deploy them |
| Database changes | Same split — see doc 05 | No |
| Website (algoinsight.in, www) | Lovable **Publish** | **No** — needs Publish click |
| Android app | `npm run android:sync` (builds first) → Android Studio release AAB → Play Console | No |
| iOS app | `npm run ios:build` → Xcode / Xcode Cloud (`ci_scripts/ci_post_clone.sh`) → App Store | No |

Publishing the website does **not** update installed apps; native apps bundle their own `dist` (`capacitor.config.ts`, `webDir: dist`).

## 2. Versions [REPO]
- December 2026: `package.json` 5.7.0; Android `versionCode 601`, `versionName "6.01"`; iOS 5.9.1 (591).
- Forced-update gate: `app_releases.minimum_supported_build` (checked by `useUpdateCheck`). Raise it only after the new version is live in both stores.

## 3. Build scripts [REPO]
- `prebuild`/`predev`: `scripts/generate-sitemap.ts`; `postbuild`: `scripts/prerender-seo.ts`.
- On Windows `android:sync` needs `--script-shell="C:/Program Files/Git/bin/bash.exe"`.
- `android:sync` also runs `ensure-admob-android.mjs` (re-injects AdMob App ID).
- `ios:sync` runs Google sign-in config + Apple sign-in SPM + Google audience patches; `postinstall` repeats the patches.

## 4. Pending releases
See [PROJECT_AUDIT_REPORT.md](../PROJECT_AUDIT_REPORT.md#release-order).

## 5. Daily operations
Run the health checks in doc 04 §health: negative cash, stuck `email_dispatches` (pending/unknown > 1 h), failed `notification_job_runs`, `billing_provider_events` with attempts ≥ 12, pending Google Play purchases (KI-11).

## 6. Secrets in use (names only) [REPO]
RESEND_API_KEY, LOVABLE_API_KEY (AI gateway), cron secret via `public.get_cron_secret()`, RETRY_PENDING_PURCHASES_SECRET, Razorpay key/secret/webhook secret, Google Play service account, Apple shared credentials, FCM service account. Set them in both projects; check with `npx supabase secrets list --remote=<project>`.

## 7. Incident quick actions
| Symptom | First check |
|---|---|
| No emails | `email_send_log` errors; Resend key valid; domain verified |
| No pushes | `notification_job_runs` failed rows; send-push logs |
| Trades failing 503 | Yahoo/Binance price fetch in paper-trade logs |
| Payments not activating | `billing_provider_events` attempts, reconciler logs |
| Cron silent | `cron.job_run_details` via schedule tools; x-cron-secret header present |

# 02 — Repository File Catalog

> For the folders of today see [AGENTS.md](../AGENTS.md#folders).

Machine-readable inventory: [`inventory/files.csv`](inventory/files.csv) — every tracked file with area, size and audit status. Excluded: `android/app/src/main/assets/public/**` (generated web bundle copied by `cap sync`), `android/.gradle/**` (build cache), `.env` (auto-generated, contains only publishable values).

Audit status values: `inventoried` (listed and categorised, not line-reviewed), `reviewed` (read in full for this handbook), `reviewed+tested`. The CSV lists the files of October 2026; it is not updated any more.

## Counts by area (October 2026) [REPO]
| Area | Files | Location | Notes |
|---|---|---|---|
| supabase-migration | 324 | `supabase/migrations/` | Timestamped SQL, historical schema |
| edge-function | 128 | `supabase/functions/` | 68 functions + `_shared/` helpers and templates |
| component | 204 | `src/components/` | UI incl. shadcn `ui/` |
| lib | 138 | `src/lib/` | Indicators, strategy engine, billing/auth clients, SMC |
| app-other | 54 | `src/` (assets, contexts, integrations, services, workers, i18n, config) | `integrations/supabase/*` auto-generated |
| hook | 47 | `src/hooks/` | |
| page | 31 | `src/pages/` | Plus 21 admin, 14 SEO |
| android-native | 57 | `android/` | Manifest, styles, Java, gradle |
| ios-native | 34 | `ios/` | Swift plugins (billing, ads, theme), plist, entitlements |
| drizzle-migration | 20 | `drizzle/` | 9 SQL + journal + snapshots + blank schema |
| config | 25 | root | vite, tailwind, tsconfig, capacitor, eslint, package |
| static | 17 | `public/` | favicon, ads.txt, robots, FCM SW, logos |
| test | 11 | `src/test/` | Vitest |
| build-script | 7 | `scripts/` | sitemap, prerender, iOS/Android patchers |
| lovable-meta | 25 | `.lovable/` | memory, plans, rules, billing-fix notes |

## Security-critical files (to be `reviewed` in Batches 3–4)
- `supabase/functions/paper-trade/index.ts` — sole client trade path
- `supabase/functions/_shared/auth/{adminCaller,cronGuard,googleOidc}.ts`, `_shared/edgeGuard.ts`
- `supabase/functions/_shared/google-play-payments.ts`, `_shared/payments/*`, `verify-apple-purchase`, `razorpay-*`, `payment-webhook`
- `supabase/functions/send-transactional-email`, `request-password-reset`, `send-push`
- `src/lib/{capacitorAuth,androidApplePkce,appleAuthFlow}.ts`, `src/pages/{AuthPage,AuthCallbackPage,NativeAuthRelay}.tsx`
- `android/app/src/main/AndroidManifest.xml`, `ios/App/App/Info.plist`, `App.entitlements`
- `drizzle/migrations/0005`–`0008`

## Do-not-edit (auto-generated)
`src/integrations/supabase/client.ts`, `types.ts`, `previewAuthStorage.ts`, `.env`, `drizzle/schema.ts`, `drizzle/migrations/meta/*`.

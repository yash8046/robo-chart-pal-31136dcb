# 16 — Running Independently of Lovable

> **State on 24 December 2026:** the move has started. Steps 1, 3 and 7 are done for the own project `oeizvgtxbhpjleqisiee`; steps 2 (secrets), 4 (scheduled jobs: only limit orders, SIPs, F&O orders and GTTs run), 6 (auth settings, not checked) and 8 (website) are open. Details: [ARCHITECTURE.md](../ARCHITECTURE.md#two-backends).

## 1. Lovable dependencies [REPO]

| Dependency | Where | Replaceable by |
|---|---|---|
| Lovable Cloud (Postgres, auth, storage, Edge Functions, pg_cron) | whole backend | Self-managed Supabase project (same APIs) |
| Lovable AI Gateway (`LOVABLE_API_KEY`) | ai-* functions, AlgoBot | Direct Google Gemini / OpenAI API with the same prompt code |
| Lovable hosting + Publish | algoinsight.in website | Any static host (Vite `dist`) with SPA fallback |
| `lovable-agent-playwright-config` | playwright.config.ts | Plain Playwright config |
| Auto-generated files (`src/integrations/supabase/client.ts`, `types.ts`, `.env`) | app | Regenerate with Supabase CLI |
| Connector gateway | **no longer used** for Resend (direct API since 2026-10-12) | — |

Native apps (Capacitor, Android Studio, Xcode), Resend, Razorpay, Google Play, App Store, FCM, Yahoo, Binance are already independent of Lovable.

## 2. Migration path (outline)
1. Create new Supabase project; restore schema dump + data (doc 15). File replay is not sufficient (doc 05).
2. Copy secrets (names in doc 14 §6) into the new project.
3. Deploy all functions: `supabase functions deploy` (keep `verify_jwt` per `supabase/config.toml`).
4. Recreate the 39 pg_cron jobs with the new URL and x-cron-secret header; recreate `get_cron_secret()` value.
5. Replace `LOVABLE_API_KEY` calls with a direct AI provider key; keep per-user rate limits.
6. Update auth: OAuth providers, redirect allow-list (incl. `https://algoinsight.in/auth/callback?native=1`), auth email hook → `auth-email-hook`.
7. Point app `.env` (`VITE_SUPABASE_URL`, publishable key) at the new project; rebuild web and both native apps — **old installs keep talking to the old backend until updated**.
8. Move DNS for algoinsight.in to the new host.

## 3. Risks
- Auth users and password hashes need a supported export; [UNVERIFIED] whether available on Lovable Cloud.
- Service-role key and DB password are not accessible on Lovable Cloud — data export depends on platform tools/support.
- Installed apps hard-code the backend URL; a cutover needs a forced update (minimum_supported_build).

## 4. Not verified
No migration rehearsal has been done. Auth export, backup access and AI-provider swap are untested.

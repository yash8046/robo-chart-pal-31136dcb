## Admin API Keys Manager

A new **Super Admin → API Keys** page where you can view, edit, and rotate all third-party API credentials live — no redeploy needed. Edge functions read from the database first and fall back to environment secrets.

### What you get

A new admin page at `/admin/api-keys` with 4 collapsible sections:

1. **Razorpay** — Key ID, Key Secret, Webhook Secret, Mode (test/live)
2. **AI Providers** — Lovable AI key, Gemini key, OpenAI key, default model
3. **Market Data** — Yahoo Finance base URL, Binance base URL, request timeout, rate limit per minute
4. **Push / FCM** — FCM server key, FCM project ID, VAPID public key

Each field:
- Masked by default (`••••••1234`), click eye to reveal
- "Save" button per section with confirmation toast
- "Test connection" button per section (calls a small ping edge function)
- Last-updated timestamp + which admin updated it
- Every change written to `admin_audit_logs`

### Security model

- New table `api_settings` (key, value, category, updated_by, updated_at)
- RLS: **super_admin only** can read/write (your existing `has_role(uid, 'super_admin')`)
- Service role (edge functions) can read all values
- Anon/authenticated users blocked entirely
- Audit log entry on every save (without logging the secret value itself — only the key name)

### Edge function integration

A new helper `supabase/functions/_shared/apiSettings.ts`:

```ts
getApiSetting(key: string): Promise<string | null>
// Reads from api_settings table first, falls back to Deno.env
```

Updated functions to use the helper (env fallback preserved):
- `razorpay-create-order`, `razorpay-verify-payment`, `razorpay-webhook`
- `ai-analysis`, `algo-bot`, `explain-chart`
- `yahoo-finance`, `market-movers`
- `send-push`

In-memory cache (60s) inside the helper so we don't hit the DB on every request.

### Files

**New**
- `supabase/migrations/...` — `api_settings` table + RLS + seed rows
- `supabase/functions/_shared/apiSettings.ts` — helper
- `supabase/functions/admin-test-api/index.ts` — connection test (super_admin gated)
- `src/pages/admin/AdminApiKeysPage.tsx` — UI
- `src/components/admin/MaskedKeyInput.tsx` — reusable masked input

**Edited**
- `src/App.tsx` — add `/admin/api-keys` route
- `src/pages/admin/AdminDashboardPage.tsx` — add nav link
- `supabase/functions/razorpay-*` etc. — swap `Deno.env.get` calls for `getApiSetting`

### Trade-offs you should know

⚠️ **Storing secrets in the database is less secure than Supabase Secrets**, because:
- Anyone with the super_admin role can read them in plaintext from the UI
- A future SQL injection or RLS misconfiguration would expose them
- The DB backup contains them in cleartext

For a single-founder app this is usually fine. If you ever add more admins, consider tightening to a `super_admin_keys` role distinct from regular admin.

### After approval

I'll run the migration, then write all the code in one pass. You'll be able to swap test→live Razorpay keys from the admin page without redeploying.
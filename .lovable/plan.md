# Zero-Trust Update Management — Implementation Plan

## 1. Build-time version injection (client)

Add to `vite.config.ts`:
- `define.__APP_VERSION__` and `__BUILD_NUMBER__`, sourced from env (`VITE_APP_VERSION`, `VITE_BUILD_NUMBER`) with package.json fallback.
- New file `src/lib/appVersion.ts` exports `APP_VERSION`, `BUILD_NUMBER`, `PLATFORM` ("web" | "android" | "ios" via Capacitor.getPlatform), `ENVIRONMENT` (`import.meta.env.MODE`).
- Initial values: `APP_VERSION="5.0.0"`, `BUILD_NUMBER=120`. Admin sets the next release.

## 2. Database (one migration)

New tables in `public`:

**`app_releases`** — every release row, only ONE row may be active per platform at a time
- `version` text, `build_number` int, `platform` text ('android'|'ios'|'web'), `update_type` text ('optional'|'recommended'|'mandatory'), `force_update` bool, `minimum_supported_build` int, `release_notes` text, `activation_date` timestamptz, `active` bool, `store_url` text

**`app_update_events`** — analytics
- `user_id` (nullable), `event` text, `platform` text, `client_build` int, `latest_build` int, `update_type` text, `metadata` jsonb

**`user_update_dismissals`** — per-user "show again later" for optional updates
- `user_id`, `build_number`, `dismissed_at`

RLS + GRANTs:
- `app_releases`: `SELECT` to anon + authenticated (publicly readable — never trust client anyway), `ALL` to admins via `has_role(uid,'admin')`.
- `app_update_events`: `INSERT` to authenticated + anon, `SELECT` to admins.
- `user_update_dismissals`: per-user `ALL`.

Partial unique index ensures at most one `active=true` row per `platform`.

## 3. Server-side enforcement (the zero-trust core)

New shared helper `supabase/functions/_shared/versionGate.ts`:
```ts
// Returns null if request is allowed; returns a Response (HTTP 426) if blocked.
export async function enforceVersionGate(req: Request, admin: SupabaseClient): Promise<Response | null>
```
It reads from request headers:
- `x-app-build` (int)
- `x-app-version` (string)
- `x-app-platform` ('android'|'ios'|'web')

Looks up the single active release for that platform from `app_releases`:
- If `client_build < minimum_supported_build` OR (`force_update=true` AND `client_build < build_number`) → return 426 with `{ requires_update:true, update_type, minimum_supported_build, latest_build, store_url, release_notes }`.
- Missing headers on a protected function → treat as build 0 → blocked.
- Cached in-memory per cold start for 60s to avoid extra DB hits.

Apply to every protected edge function. Specifically wire into:
- send-push, retry-push, notify-* (skip — server-triggered, no client headers)
- execute-limit-orders, crypto-limit-check (server-triggered, skip)
- **Client-callable functions** (will retrofit):
  - all `ai-*` analysis functions
  - `sip-execute-now`, `sip-cancel`, `sip-pause`
  - `place-paper-trade`, `close-paper-position` (if present — will grep)
  - `yahoo-quote`, `binance-*` quote endpoints
  - `purchase-*`, `credit-*` endpoints
  - any function the React client calls directly

(I will grep `supabase.functions.invoke(` in `src/` to enumerate and retrofit exactly that set; non-public/internal cron functions are exempt.)

Also create a small **`version-check`** edge function the client polls on app boot + every 15 min + on visibility-change, returning the active release (no auth needed, public-readable table).

## 4. Client integration

- `src/lib/supabaseFetchHook.ts` — wrap `supabase.functions.invoke` and `supabase` global fetch with an interceptor that:
  - Injects `x-app-build`, `x-app-version`, `x-app-platform` on every outgoing request.
  - On any `426` response, dispatches `useUpdateStore.setRequired(payload)` and rejects the call.
- `src/stores/updateStore.ts` (Zustand) — holds current update state: `none | optional | recommended | mandatory_blocking`.
- `src/hooks/useUpdateCheck.ts` — on mount, on visibility change, every 15 min: calls `version-check`, computes state.
- `src/components/UpdateGate.tsx` — mounted in `App.tsx` above the router:
  - **Mandatory**: full-screen blocking modal, no skip/back/close, captures Android back button via Capacitor, shows version/build/release notes + "Update Now" → opens store URL.
  - **Recommended**: dismissible banner that returns next launch.
  - **Optional**: dismissible banner, suppressed for N hours via `user_update_dismissals`.

## 5. Admin panel

New page `src/pages/admin/AdminUpdatesPage.tsx` (linked from `AdminSidebar`):
- List of `app_releases` with filters per platform.
- Form fields exactly matching the spec: version, build_number, release_notes (markdown), update_type, force_update, minimum_supported_build, activation_date, active toggle, store_url.
- Actions: Create, Edit, Disable, Schedule (set activation_date in future), Promote (Optional → Recommended → Mandatory dropdown).
- Toggling `active=true` on a row auto-deactivates other rows for the same platform (via DB trigger).
- Live preview of how it will look on the client.

## 6. Analytics events

Insert into `app_update_events` from both client and server:
- Client (via direct supabase insert): `update_prompt_shown`, `update_prompt_dismissed`, `update_started`, `update_completed`, `update_check_failed`
- Server (from versionGate): `mandatory_update_blocked`, `backend_update_rejection`

## 7. Edge cases handled

- **Offline launch**: `version-check` failure → keep last known good in `sessionStorage` (NOT for enforcement, only for showing banner); enforcement still happens server-side on every call.
- **Stale sessions**: every API call carries headers → server re-validates each time.
- **Multiple tabs**: BroadcastChannel sync of update state.
- **Bypass attempts**: server is sole gatekeeper; tampering with headers just lowers the reported build and still blocks.
- **Rollback**: admin sets older row `active=true`; trigger flips the previously-active one off.
- **Multiple active configs**: prevented by partial unique index `WHERE active`.

## Out of scope (will not change)
- Server-triggered cron edge functions (notify-*, sip-cron, retry-push, execute-limit-orders) — these never receive client traffic, so no gate.
- Capacitor native version detection — explicitly excluded per requirements.

## Sequencing
1. Migration (tables + RLS + GRANTs + trigger + seed initial release row at build 120).
2. Build-time injection + appVersion module.
3. `version-check` edge function + shared `versionGate.ts`.
4. Retrofit gate into client-callable edge functions.
5. Client: invoke interceptor, update store, UpdateGate UI.
6. Admin page + sidebar entry.

After approval I'll execute steps 1–6 sequentially.
# 06 — Backend Functions

All 87 functions with caller check, input, answer and errors are in [API_DOCUMENTATION.md](../API_DOCUMENTATION.md). Rules for writing one: [supabase/functions/AGENTS.md](../supabase/functions/AGENTS.md).

## Findings of October 2026 (all closed)
- F-06-1: seven functions had no caller check. Fixed on 2026-10-12, see doc 11.
- F-06-2: `process-billing-events` and `retry-pending-purchases` used their own secrets. Both accept the scheduler check now; `BILLING_EVENTS_WORKER_SECRET` was removed in December 2026.
- F-06-3: staff functions had no common role check. Since December 2026 they share `_shared/auth/adminCaller.ts`.

## Deploy
Own project: `npx supabase functions deploy <name> --use-api --remote=oeizvgtxbhpjleqisiee`. Lovable Cloud: through the Lovable agent. A push to GitHub alone deploys neither (checked in December 2026). `verify_jwt` comes from `supabase/config.toml`. If a function needs a new database object, apply the migration first.

## Server-only database functions (KI-13/KI-14, 2026-10-12)
These database functions can be called only with the service-role key (Edge Functions) or from pg_cron/other definer functions — never with the public key or a user session: `mark_google_play_entitlement_state`, `record_abuse_event`, `auto_ban_user`, `claim_billing_events`, `check_ai_daily_token_quota`, `check_rate_limit`, `log_user_ip`, `expire_lapsed_plans`, `expire_overdue_subscriptions`, `allocate_daily_subscription_credits`, `ensure_credit_balance`, `ai_analysis_reap_stale`, `resolve_user_price_country`, and the cleanup_* / `delete_expired_notifications` jobs. `admin_ban_info` requires `panel.read.bans`; `get_order_system_diagnostics` requires an admin session. New callers must use the service-role client.

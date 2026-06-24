## Goal

Make achievement profit monotonic (never decreases), back it with a persisted server-side value, cover all asset types, expose admin controls, and migrate the local-only counters (daily missions, AI signal uses, etc.) to the cloud so reinstalls don't wipe progress.

## 1. Database

New migration adding:

- `profiles.highest_achievement_profit numeric not null default 0` — the watermark we read against milestone thresholds.
- `profiles.current_achievement_profit numeric not null default 0` — last computed total (for admin display + delta detection).
- `profiles.achievement_profit_last_recalc timestamptz`.
- New table `public.user_tracking_counters (user_id uuid, key text, value bigint, updated_at timestamptz, primary key (user_id, key))` to replace the per-device `userLocalStorage` counters. RLS: user sees/edits own rows; service_role full.
- New table `public.user_daily_missions_state (user_id uuid, mission_date date, mission_id text, progress int, completed_at timestamptz, primary key (user_id, mission_date, mission_id))` so mission progress survives reinstall.
- `public.user_ai_signal_log` already exists via `ai_usage`; we'll read from it instead of localStorage for the AI counters.
- RPC `public.recalc_achievement_profit(_user_id uuid)` — sums realized P&L from `paper_trades` + `sip_transactions` + unrealized from `paper_positions` + `sip_holdings`, computes `current = realized + unrealized`, sets `highest = greatest(highest, current)`, updates `current_achievement_profit`, returns the new row.
- RPC `public.recalc_achievement_profit_all()` — admin only (via `has_role`), loops users via `perform recalc_achievement_profit(id)`.
- RPC `public.admin_force_unlock_achievement(_user_id, _achievement_id)` and `public.admin_reset_achievement(_user_id, _achievement_id)` — admin only.
- Trigger on `paper_trades` insert/update + on `paper_positions` price refresh path: call `recalc_achievement_profit(NEW.user_id)`. (Position price updates are client-side, so we'll also trigger from the client after position recompute — cheap RPC.)
- Backfill block at end of migration: `select recalc_achievement_profit(id) from profiles;` so existing users get an immediate watermark from history.

## 2. Achievement engine (client)

- `AchievementStats.totalProfit` now means **highestAchievementProfit** (the watermark). A new field `currentProfit` is added for display only.
- `useGamification` reads `profiles.highest_achievement_profit` and exposes it through the stats object. After each trade close / position price refresh it calls `recalc_achievement_profit` and merges the response.
- `useAchievementMigration` keeps its local fallback (max of locally-computed current vs. server highest) so users still earn milestones offline; on next online tick the RPC reconciles.
- Coverage update: profit calc includes `paper_trades` (stock + crypto + sip mode), `sip_transactions`, `paper_positions`, `sip_holdings`. Manual portfolio entries are already in `paper_trades` mode='manual' — included.

## 3. Local-storage → cloud migration

- New `src/lib/serverCounters.ts` wrapping `user_tracking_counters` with optimistic localStorage cache + write-through to Supabase. `getUserCounter`/`incrementUserCounter` become async-aware: read cache synchronously, hydrate from cloud on login, write-through on increment.
- One-time migrate-on-login: read all existing localStorage tracking keys for the user, upsert max(local, server) into `user_tracking_counters`, then keep both in sync.
- Daily missions: `useDailyMissions` switches its progress store from localStorage to `user_daily_missions_state` (same hydrate-from-cloud + write-through pattern). Mission seed for the day still cached locally.
- AI signal counters: derive `ai_insight_uses` from existing `ai_usage` row count instead of localStorage. Keep localStorage as a cache only.

## 4. Admin panel

In `src/pages/admin/AdminUsersPage.tsx`, add an "Achievements" section to the user detail drawer:

- Cards showing **Current profit** and **Highest achievement profit** side-by-side with last-recalc timestamp.
- "Recalculate this user" button → `recalc_achievement_profit(user_id)`.
- List of all achievements with unlocked badge + per-row "Force unlock" / "Reset" buttons.
- Bulk action on the user list: "Recalculate achievements for all users" → `recalc_achievement_profit_all()` with progress toast.

## 5. Edge function / cron

New edge function `recalc-achievements-cron` (daily 03:00 IST via `pg_cron` + `pg_net`) calling `recalc_achievement_profit_all()` so the watermark stays fresh even for users who don't open the app.

## 6. Files touched

- `supabase/migrations/<ts>_achievement_watermark.sql` (new)
- `supabase/functions/recalc-achievements-cron/index.ts` (new)
- `src/lib/achievementProgress.ts` — split `totalProfit` (watermark) vs `currentProfit`
- `src/lib/tradingProfit.ts` — extend to include SIP holdings/transactions
- `src/lib/serverCounters.ts` (new)
- `src/hooks/useGamification.ts` — load/persist watermark, expose `currentProfit`
- `src/hooks/useAchievementMigration.ts` — use server watermark, async counters
- `src/hooks/useDailyMissions.ts` — server-backed mission state
- `src/lib/userLocalStorage.ts` — proxy to `serverCounters`
- `src/pages/admin/AdminUsersPage.tsx` — Achievements admin section

## Open questions before I build

1. Mission state cloud storage — keep daily missions device-local with a "completed today" flag synced to cloud (lightweight), or full per-mission progress sync (heavier writes but exact)?
2. Recalc trigger frequency — every trade insert is fine, but should I also trigger on every position price tick (every 60s for open positions), or only on close? Triggering on every tick keeps watermark fresh but adds RPC traffic.
3. Admin "Reset achievement" — should it also subtract the XP that was awarded for unlocking it, or leave XP/level untouched?

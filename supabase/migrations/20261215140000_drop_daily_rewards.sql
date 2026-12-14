-- PR 1 · Drop daily credits + daily missions server pieces.
--
-- Client code that calls these is deleted in the same PR. The daily_credits
-- column on user_subscriptions stays for backward compat during rollout —
-- a follow-up migration drops it once no readers remain in prod.
--
-- Kept (unrelated to the daily-reward sunset):
--   - ai_daily_quotas + check_ai_daily_token_quota    (AI rate-limit, still used)
--   - admin_daily_stats + rollup_admin_daily_stats    (admin metrics)
--   - daily_insight_count / daily_backtest_count / daily_us_insight_count
--       (per-plan daily feature limits, still used)

-- ─── Daily-mission tables + state ───────────────────────────────────────
DROP TABLE IF EXISTS public.user_daily_missions_state CASCADE;
DROP TABLE IF EXISTS public.daily_missions CASCADE;
DROP TABLE IF EXISTS public.daily_xp_caps CASCADE;

-- ─── Daily-mission RPCs ────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.claim_daily_mission_bonus() CASCADE;
DROP FUNCTION IF EXISTS public.reroll_daily_mission(
  _user_id uuid, _mission_db_id uuid, _new_mission_id text, _new_title text,
  _new_description text, _new_target integer, _new_xp_reward integer
) CASCADE;
DROP FUNCTION IF EXISTS public.update_mission_progress(
  _user_id uuid, _mission_id uuid
) CASCADE;

-- ─── Daily-credit grant RPCs ───────────────────────────────────────────
-- Nothing in cron.job references these after the sunset; the client
-- claim-daily-credits edge function (deleted in this PR) was the only
-- live caller.
DROP FUNCTION IF EXISTS public.allocate_daily_credits_for_all() CASCADE;
DROP FUNCTION IF EXISTS public.allocate_daily_subscription_credits(_user_id uuid) CASCADE;

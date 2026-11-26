-- Tiered F&O polling cadence (ZeroStake-mirrored).
--
-- Updates the admin feature flags that drive the chain / futures / quote
-- refetch interval on the client:
--
--   fno_chain_poll_seconds     = 1   (absolute floor — never below)
--   free_chain_poll_seconds    = 5   (free-tier tick; was 30)
--   pro_chain_poll_seconds     = 1   (pro-tier tick; was 5 — admin can push
--                                     lower to approach the 12x target
--                                     once Groww capacity + CPU are measured)
--   fno_degraded_poll_seconds  = 30  (closed market / stale snapshot fallback)
--
-- The server (fno-live) is single-flight per instrument — one upstream Groww
-- call per `FNO_REFRESH_SECONDS` tick is fanned out to every subscribed
-- client — so lowering client cadence does NOT linearly multiply Groww load.
-- See supabase/functions/fno-live/config.ts for the server-side defaults.

INSERT INTO public.feature_flags (key, enabled, value) VALUES
  ('fno_chain_poll_seconds', true, to_jsonb(1)),
  ('free_chain_poll_seconds', true, to_jsonb(5)),
  ('pro_chain_poll_seconds', true, to_jsonb(1)),
  ('fno_degraded_poll_seconds', true, to_jsonb(30))
ON CONFLICT (key) DO UPDATE SET
  enabled = EXCLUDED.enabled,
  value = EXCLUDED.value,
  updated_at = now();

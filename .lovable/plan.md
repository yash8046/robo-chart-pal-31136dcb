# DB Compute & Rollback Reduction Plan

## Read this first — billing truth

The "Database server / Cloud compute micro" line is a **fixed hourly charge** for the always-on instance. Nothing in this plan reduces that number while you stay on `micro` — the only way to lower it is to pause the project or move down a tier (not available below `micro`). What this plan actually reduces:

- **Variable Cloud costs** — cloud-functions invocations, egress, cached-egress.
- **Compute headroom** on the micro — lower memory %, fewer rollbacks, fewer connections. This delays the day you'd otherwise need to size *up* to `small` (which is billed higher). So the savings are "avoided future upgrade", not "cheaper micro".
- **User-visible perf** — fewer 7s notification-query outliers, faster paper_trades / daily_missions reads.

I'll say this explicitly in the final report too, per your instruction.

---

## Phase 1 — Indexes (safe, ~5 min)

Verify with `pg_indexes` that no equivalent composite already exists on `(user_id, created_at)` / `(user_id, mission_date)` / `(user_id, market, created_at)`. If any exist, skip that one. Migrate the missing ones with `CREATE INDEX IF NOT EXISTS` (not CONCURRENTLY — migrations run inside a transaction). Run `EXPLAIN` before/after on one representative query per index to confirm the planner picks it.

## Phase 2 — Rollback root cause (investigate BEFORE fixing)

Rollbacks come from: RLS denials, unique-constraint violations on UPSERT/INSERT, statement timeouts, deadlocks, and edge-function errors. Diagnostic steps I'll run:

1. `pg_stat_database` for rollback rate per DB, `pg_stat_user_tables` for tables with highest n_tup_del + failed inserts.
2. `supabase--analytics_query` on `postgres_logs` filtered by `error_severity in ('ERROR','FATAL')` last 24h, grouped by SQLSTATE.
3. Cross-check top SQLSTATE with the source table (23505 dup key, 42501 RLS, 40P01 deadlock, 57014 timeout).

Fix the top 1–2 sources only. Common suspects here given the schema:
- `credit_ledger` unique(user_id, idempotency_key) — expected duplicates from idempotent replays; if these are the majority, wrap in `ON CONFLICT DO NOTHING` at the write site.
- `stock_quotes_cache` UPSERT race — Phase 3 will kill this class.
- `billing_provider_events` claim loop — check for benign advisory-lock skips.

I'll report the actual distribution before touching anything.

## Phase 3 — `stock_quotes_cache` dedupe

Two problems: 420k reads, 130k writes, most for a small hot set of symbols. Fix in the edge layer (`supabase/functions/_shared/cache.ts` / the yahoo-finance / quote functions):

- **In-memory L1 cache** per edge instance keyed by cache_key with a short TTL (30–60s for quotes). Hit L1 → return, no DB read.
- **In-flight promise map** — concurrent misses on the same key await the same fetch promise. Only one DB read + one upstream fetch.
- **Write-on-change / write-on-miss** — only UPSERT when (a) key missing in DB, (b) DB row expired, or (c) payload hash changed vs last write. Skip UPSERT on cache hits and on identical-payload refreshes.
- **Do not** extend TTL on `stock_quotes_cache` for tradeable quotes beyond current bounds; only add L1 in front.

Expected drop: SELECT 420k → ~50k, UPSERT 130k → ~20k.

## Phase 4 — Cron trims (surgical)

Audit each `*/5` and `* * * * *` job's average work-per-run via `cron.job_run_details`. Rules I'll apply:

| Job | Change | Why safe |
|---|---|---|
| `process-billing-events` | 1m → 2m; keep 1m only if inbox depth avg > 0 | Razorpay/Play webhooks still land in inbox instantly; worker delay ≤ 2 min |
| `retry-pending-purchases` | 5m → 15m | These are failure retries with backoff already |
| `retry-push` | 5m → 15m | Same |
| `notify-market-sessions` | 5m → run only at session boundaries via targeted schedule | Blindly-5m is wasteful |
| `execute-limit-orders-hourly-24x7` | Keep 5m during market hours; 15m off-hours crypto-only | Correctness-sensitive |

Every touched worker gets a cheap early-exit `SELECT 1 FROM … WHERE pending LIMIT 1` before any heavy query.

## Phase 5 — Connections

36/60 is fine but I'll check for: edge functions creating a fresh `createClient` per request without reuse, idle-in-txn from unfinished `await`s inside `.rpc`. Fix by hoisting the client to module scope where safe (service-role client). No pool-size changes.

## Verification after each phase

- Phase 1: `EXPLAIN` on affected queries.
- Phase 2: re-query rollback SQLSTATE distribution.
- Phase 3: re-check `pg_stat_statements` for the two cache queries after 30 min of traffic.
- Phase 4: `cron.job_run_details` counts.
- Phase 5: `pg_stat_activity` connection breakdown.

## Final report will include

Before/after: two cache-query call counts, rollback rate, connection count, top-10 slow queries, cron exec/day, indexes created, dedupe hot spots found, cron/frontend loops discovered, RLS/constraint error breakdown, estimated workload drop %, and the honest billing statement from the top of this plan.

## Risk gates — I'll stop and confirm before

- Touching any billing/webhook cron interval.
- Changing any UPSERT semantics on `credit_ledger`, `purchases`, `google_play_purchases`, `billing_provider_events`.
- Any migration beyond the 3 indexes.

Ready to start Phase 1 on your go-ahead.

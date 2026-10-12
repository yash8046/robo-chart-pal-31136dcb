# 12 — Performance, Cost and Scale

Evidence labels: [REPO] code read · [LIVE] measured against the live backend on 2026-10-12 · [UNVERIFIED] not measured.

## 1. Cost baseline (credit ledger) [LIVE]

Window: 2026-09-29 00:00 UTC → 2026-10-12 04:52 UTC, project scope.

| Item | Requested credits | Recorded credit deductions | Funding marker |
|---|---|---|---|
| build_mode (agent work) | 2.70 | 2.70 | allowance coverage |
| Cloud runtime (compute, DB, functions, egress, AI) | no records in window | no records in window | — |

- Only 13 build rows, all on 2026-10-12 — consistent with the project having just moved workspaces. Runtime rows from the old workspace are not visible here.
- **No runtime records does not mean zero runtime cost.** Recording lags, and the previous workspace's history is out of scope. Cash paid and cash savings are unknown (no invoices retrieved).

### Current unit rates (before allowances) [LIVE]
| Meter | Rate |
|---|---|
| Compute | pico 0.077 · micro 0.103 · small 0.168 · medium 0.330 · large 0.619 credits/instance-hour |
| DB storage | 0.000856 credits/GB-hour |
| File storage | 0.000144 credits/GB-hour |
| Egress | 0.45 credits/GB (cached 0.15) |
| Edge function | 0.00001 credits/invocation |
| Realtime | 0.0000125 credits/message |

Instance size in use: [UNVERIFIED] (not read in this batch).

## 2. Resource inventory [LIVE]

| Resource | Measured |
|---|---|
| Database size | 319 MB |
| Largest tables | analytics_events 22 MB, profile_onboarding_audit 20 MB, order_execution_events 20 MB, notifications 14 MB, stock_quotes_cache 5 MB |
| Storage | 2 buckets, 1,037 objects, 469 MB |
| Active pg_cron jobs | 39 (doc 04 recorded 41; KI-12 dead job still present) |
| Edge function directories | 69 incl. `_shared` [REPO] |

DB storage is allocated capacity: deleting rows does not shrink the billed disk.

## 3. Scheduled load [LIVE schedules]

Highest-frequency jobs (possible executions, not observed runs):
- `*/5 * * * *` ×2 (incl. process-billing-events) → 288 runs/day each.
- `*/5 3-22 * * 1-5` (market-hours order fill) → ~228/weekday.
- `*/15 * * * *` ×2 (incl. retry-pending-purchases, dead retry-push — KI-12) → 96/day each.
- `*/10` market windows ×2, hourly jobs ×5, remainder daily/weekly.

Rough ceiling ≈ 1,300 scheduled invocations/day ≈ 0.013 credits/day at the function rate — **estimate**, excludes downstream DB, AI and egress work.

## 4. Optimization candidates (not measured)

| # | Candidate | Evidence | Saving |
|---|---|---|---|
| C1 | Unschedule `retry-push-every-15min` (target doesn't exist) | [LIVE] KI-12 | 96 wasted pg_net calls/day; credit impact negligible |
| C2 | Retention for `analytics_events`, `profile_onboarding_audit`, `order_execution_events`, `notifications` | [LIVE] sizes | Slows growth; does **not** reduce allocated disk |
| C3 | Client polling (`setInterval`/`refetchInterval` in ~20 files incl. useSipLivePrices, AISignals, ExploreStocks, AdminHealthPage) | [REPO] | Unknown — needs function invocation counts per caller |
| C4 | Billing worker every 5 min even when inbox empty | [LIVE] schedule | Small; only matters if it keeps compute active |

Existing protections [REPO]: AI 10-min cache, movers 3-min cache, Binance batch tickers, Yahoo spark batch (≤20 symbols), send-push batch (≤50), AI per-user rate limits.

## 5. Scale limits known [REPO/LIVE]
- Function-to-function calls rate-limited ~30 per trace (reason for push batching).
- Yahoo is unofficial — no SLA; crumb changes break fundamentals.
- `check_rate_limit` fails open by convention.

## 6. Next measurement
1. Read compute size and DB health (`db_health`, `slow_queries`) over a representative week.
2. Re-pull the ledger after ~7 days in this workspace for runtime categories.
3. Edge-function invocation counts per function to size C3.

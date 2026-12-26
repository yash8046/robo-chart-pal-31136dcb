# 04 — Database Operations

## Access
- Lovable Cloud: Backend view in Lovable, or the agent's read-only query tool. No Supabase dashboard access; service-role key and DB password are not available to the owner.
- Self-hosted / exported: standard `psql` (see doc 16).

## Scheduled maintenance (pg_cron) [LIVE]
43 jobs in December 2026, all listed in [DATABASE.md](DATABASE.md#scheduled-jobs). Maintenance-type jobs:
| Job | Schedule (UTC) | Action |
|---|---|---|
| allocate-daily-subscription-credits | 35 18 * * * | `allocate_daily_credits_for_all()` |
| expire-lapsed-plans-hourly | 15 * * * * | `expire_lapsed_plans()` |
| expire-overdue-subscriptions-daily | 0 0 * * * | `expire_overdue_subscriptions()` |
| cleanup-cron-job-run-details | 0 1 * * * | delete run details > 3 days |
| cleanup-order-execution-events / -runs | 5/10 1 * * * | delete > 30 days |
| cleanup-stock-logo-fetch-logs | 15 1 * * * | delete > 7 days |
| cleanup-pg-net-responses-daily | 20 1 * * * | `cleanup_pg_net_responses()` |
| cleanup-stock-quotes-cache-daily | 40 1 * * * | `cleanup_stock_quotes_cache()` |
| cleanup-diagnostic-retention-daily | 45 1 * * * | `cleanup_diagnostic_retention()` |
| cleanup-idempotency-keys-daily | 23 3 * * * | `cleanup_expired_idempotency_keys()` |
| cleanup-old-notifications / delete-expired-notifications | 0 0 / 15 0 | notification retention |
| cleanup-ai-rate-limits-6h | 23 * * * * (hourly despite name) | `cleanup_ai_rate_limits()` |

HTTP jobs (orders, notifications, reconcilers, billing inbox, purge) are listed in [DATABASE.md](DATABASE.md#scheduled-jobs).

Inspect jobs:
```sql
select jobname, schedule, active from cron.job order by 1;
select jobid, status, start_time, left(return_message,120)
from cron.job_run_details order by start_time desc limit 50;
```

## Health checks (read-only)
```sql
-- negative virtual cash (invariant: should be 0 rows)
select user_id, market, balance, locked_balance from portfolio_balance where balance < 0;
-- positions with non-positive quantity
select id, user_id, symbol, quantity from paper_positions where quantity <= 0;
-- stuck email dispatches
select status, count(*) from email_dispatches group by 1;
-- recent notification job failures
select job_name, status, started_at, error from notification_job_runs
where status <> 'completed' order by started_at desc limit 20;
-- billing inbox backlog
select status, count(*) from billing_provider_events group by 1;
-- queue depth
select * from pgmq.metrics_all();
```
Column names in these queries come from the generated types; confirm before running against an older schema.

## Data-fix rules
- Data changes (INSERT/UPDATE/DELETE) are never migrations; run them as one-off audited statements and record them in `admin_audit_logs` where an admin RPC exists.
- Money corrections use the same RPCs the app uses (e.g. `pt_market_sell`) so ledger/trade history stays consistent — example: closing delisted-coin positions on 2026-10 [LIVE].
- Always run a dry-run SELECT showing exactly which rows change before the write.
- Never edit `credit_ledger` rows (immutable by trigger); add compensating entries.

## Retention summary
cron run details 3d · order events/runs 30d · logo fetch logs 7d · idempotency keys, notifications, diagnostics, quotes cache via their cleanup functions (windows defined in function bodies).

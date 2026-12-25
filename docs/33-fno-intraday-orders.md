# Closed-app F&O order checking

> Times changed in December 2026: NSE and BSE derivatives trade until 15:45 IST and commodity orders are checked until 23:55, see [F&O and replay](ARCHITECTURE.md#fo-and-replay). Where the text says 15:30, the exchange close of that day is meant.

## Execution

`fno-check-orders` is scheduler-only (`cronGuard`). It and authenticated `fno-paper` `fill_orders` share `_shared/options/orderWorker.ts` and `orders.ts`. They fetch server underlying prices, reject quotes older than 120 seconds (or missing exchange timestamps), and compute premiums with the chain's Black–Scholes pricing. No option-chain scraping or client fill price is accepted.

All callers load and save through `_shared/options/accountStore.ts`. `fno_commit_account` first locks the shared cash (`portfolio_balance`), then updates the account only at its expected version, adds the change in cash and recalculates the reserved cash; the wrapper `fno_commit_order_account` records order events in that same transaction. Competing foreground/scheduled executions can compute a result, but only one commits it, its ledger, its OCO sibling cancellation and its event. A conflict is retried from fresh state on the next tick. No per-order remote invocation is needed: `fnoFillOrder` is the shared internal action.

Global worker leases prevent overlapping scheduled work. Keyset paging with a persisted cursor prevents large queues starving later accounts. Runtime flags and calendars must load successfully before automated processing; trading kill pauses entry AND bracket exit fills, while expiry settlement remains independent. DAY maintenance at 15:30 releases resting order locks; expired positions remain the responsibility of the existing 15:50/09:20 settlement jobs.

## Scheduling and cost

`fno_sync_order_schedule` arms one `fno-check-orders` job on enqueue, and removes it once active orders plus bounded notification retries drain. The cron candidate window is 04:00–10:59 UTC weekdays (420 lightweight SQL checks/day while armed). `fno_dispatch_order_tick` permits HTTP calls only 09:15–15:30 IST (376/day), excludes full-day NSE/BSE closures, and never sends HTTP calls overnight/weekends. A closure for either exchange conservatively pauses this shared worker; exchange-specific special sessions are not supported. At 15:30 only maintenance runs, not new fills.

Expected upstream work: one quote per distinct active underlying per worker run, not per strike/user; shared India VIX cache, up to one VIX request per cold worker cycle. Worker reads fresh flags/specs/calendar, keyset candidate pages, each account and active orders. Unchanged order books cause no ledger writes; actual transitions perform one atomic commit. Worker records one run summary, not per-strike logs. No Redis/new service. Minute polling is necessary because future premium-crossing times are unknown; it increases Cloud usage and can miss crossings between sampled ticks. Large queues/provider latency can exceed a minute; the cursor resumes on the next tick.

## Notifications and UI

`fno_order_events` is a service-only outbox. Claimed events send personal batches through `send-push` using service-only tracking, atomic `push_alert_claim`, and `push_deliveries` receipts. Successful devices are skipped on retries; failed devices retry at most three times. Opt-outs remain respected. Claims/inbox dedupe prevent normal concurrent duplicates; an external provider accepting a push followed by a crash before its receipt is stored remains an unavoidable delivery ambiguity, not an exactly-once provider guarantee.

The foreground checker displays toasts only (no second client fill push), refreshes account/order state on resume and emits `portfolio-balance-updated` for a new F&O version. A closed app cannot receive a DOM event; reconciliation occurs when it reopens.

## Database/deployment

Migrations 0025/0026 add `fno_order_worker_config`, `fno_order_events`, active indexes, dispatch/schedule/lease/candidate/commit/event-claim functions and the order wakeup trigger. All worker tables/RPCs are service-only. Callback URL is configured as environment-specific data, not in a remix migration. Uses existing `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, stored cron secret and Firebase configuration; no new secret required. Deploy `fno-check-orders`, `fno-paper`, `send-push`; initialize config and call `fno_sync_order_schedule`. Existing settlement jobs are unchanged.

## Verification

Synthetic tests cover premiums, OCO, locks, IOC/DAY, holiday shifts, market boundaries, kill switch, stale quotes, concurrent CAS and per-device retry/dedupe. Live DB transaction verified one CAS winner, one outbox event and one worker lease; temporary rows removed. Scheduled-auth deployed call skips the closed market; ordinary signed-in calls are denied. Signed-in app account reads successfully.

Remaining: a real closed-app market-hours limit fill, bracket exit and actual device push delivery must be observed during an open session. No production clock bypass or synthetic price override was added.
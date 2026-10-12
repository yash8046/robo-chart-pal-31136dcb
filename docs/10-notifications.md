# 10 — Notifications (Push & Email)

## Push [REPO][LIVE cron]
Pipeline: pg_cron → notify-* function (cronGuard) → keyset-paged targeting RPC (`notif_eligible_devices`, mover/portfolio/milestone RPCs, `market_session_due_users`) → `createPushBatcher` → `send-push` batch (≤50 items, service role) → FCM.

| Job | Schedule (UTC) |
|---|---|
| notify-market-sessions-weekday-window | */5 3-22 * * 1-5 |
| hourly-market-notifications | 30 6,15 * * 1-5 |
| notify-portfolio-movers-hourly | 15 4-9,14-20 * * 1-5 |
| notify-watchlist-movers-hourly | 45 4-9,14-20 * * 1-5 |
| notify-crypto-movers-daily | 30 3,7,11,15 * * * (+ weekend job) |
| notify-education-daily | 0 13 * * * |
| notify-plan-expiry-daily | 30 3 * * * |
| notify-milestones-nightly | 30 21 * * * |

Reliability:
- Each run recorded in `notification_job_runs`; a failed lookup marks the run failed (never "0 recipients").
- Broadcasts with `dedupe_key`: `push_alerts` + `push_deliveries` keyed alert+user+device; claim via `push_alert_claim` (owner token + lease); resume sends only to devices without a sent record; capped attempts.
- Untracked sends retry transient FCM errors once inline. `pending_push_notifications` is deprecated (no worker).
- Function-to-function invocations are rate-limited (~30 per trace) → batching is mandatory.
- Invalid tokens: `detach_device_token`.

Stuck-job recovery:
```sql
select * from notification_job_runs where status='running' and started_at < now()-interval '30 min';
select status, count(*) from push_alerts group by 1;
```
Expired leases are re-claimable on the next run; no manual unlock needed unless the job is disabled.

## Email [REPO][LIVE-tested 2026-10]
- Sender: Resend, called directly at `api.resend.com` with the `RESEND_API_KEY` secret (no workspace connector connection required), from `alerts@algoinsight.in`, domain verified.
- Paths: `send-transactional-email` (all app emails; rejects anon key; signed-in users may only trigger their own welcome email; 20 distinct emails/address/hour), `request-password-reset`, `auth-email-hook` (auth emails via pgmq `auth_emails` + `process-email-queue`).
- Idempotency: `email_dispatches` row per logical email keyed by event-derived key; owner token + lease; states pending → sent (with Resend id) / unknown / failed; unknown outcomes never re-sent after Resend's 24 h dedupe window; Resend `Idempotency-Key` also sent.
- Logs: `email_send_log`; suppression: `suppressed_emails`; unsubscribe: `email_unsubscribe_tokens`, `/#/unsubscribe?token=…`.
- DLQs: `auth_emails_dlq`, `transactional_emails_dlq`.

Open: KI-5 (SIP confirmation/execution keys), KI-6 (delivery webhook), welcome email not live-tested.

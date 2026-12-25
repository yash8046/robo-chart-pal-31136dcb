# 10 — Notifications (Push & Email)

## Who gets what

`supabase/functions/_shared/notifications/policy.ts` holds the rules; `src/test/notificationRules.test.ts` checks them.

| Message | Sent by | Switch in Settings | Android channel | Counts for the daily limit |
|---|---|---|---|---|
| Order filled, stop-loss or target reached, order rejected or ended, GTT triggered | the function that fills the order | order messages | Orders | no |
| Partly filled | – | – | – | practice orders always fill in full |
| SIP bought, skipped or stopped | `sip-cron` | SIP updates | Orders | no |
| Price alert | `watch-prices` | price alerts | Alerts | no |
| Payment, plan ending or ended | payment functions, `notify-plan-expiry` | none, always sent | Account | no |
| Big moves in watchlist and portfolio | `notify-*-movers` | one each | Market | yes |
| Market times, learning tips, daily summary | `notify-market-sessions`, `notify-education` | shown only with the flag `market_notices_enabled` | Market | yes |
| New sign-in, changed password | Supabase Auth emails, a setting in its dashboard | none | – | – |

Removed: the push an app sent to itself after its own trade (the same fill came two or three times), "renew now" messages for plans that renew by themselves, and the second notification section in Settings.

- An app that is open shows an event once, whether it comes from the screen or as a push (`src/lib/notificationEcho.ts`).
- The app asks for permission when the user switches something on, not at the start.
- **State on 24 December 2026:** live on the own project, not on Lovable Cloud. The own project has no `FIREBASE_SERVICE_ACCOUNT_JSON`, so it writes inbox messages but sends no push. Both backends hold the same device tokens: before that key is set, switch the same jobs off on Lovable Cloud.

## Push [REPO][LIVE cron on Lovable Cloud]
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

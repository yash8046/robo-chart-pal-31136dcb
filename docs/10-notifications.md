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
| Big moves in the watchlist | `notify-watchlist-movers` | Watchlist | Market | yes |
| Big moves in the own holdings, **paid plans only** | `notify-portfolio-movers` | Holdings, locked on the free plan | Market | yes |
| Markets open and close, special sessions, summaries | `notify-market-sessions` | one per market and time, shown only with the flag `market_notices_enabled` | Market | no |
| Learning tips | `notify-education` | shown only with the flag `market_notices_enabled` | Market | yes |
| New sign-in, changed password | Supabase Auth emails, a setting in its dashboard | none | – | – |

**Paid messages.** Only the message about moves in the own holdings belongs to the paid plans (`PAID_CATEGORIES` and `PAID_SWITCHES` in `policy.ts`). The column `portfolio_updates` is on by default for everybody, and the switch in Settings did not look at the plan, so free accounts had it switched on without ever getting a message. Now a free account sees "See plans" instead of the switch, the welcome steps do not offer it, and `send-push` checks the plan again for every caller. The stored value stays, so the message starts with the upgrade.

## Market messages

`_shared/notifications/marketNotices.ts` decides everything; `src/test/marketNotices.test.ts` and `src/test/specialSessions.test.ts` check it.

- **Markets:** `IN` shares of NSE and BSE, `FNO` their futures and options, `MCX` commodities, `US`, `CRYPTO` (summaries only).
- **Times** come from the shared calendar only (`stockSession()`, `sessionOpenMs()`, `sessionCloseMs()`): F&O closes at 15:45, commodities at 23:30 or 23:55, New York at 1 p.m. on half days, nothing on a holiday.
- **One message at 9:15:** shares and F&O that open or close together are named in one message. At 15:30 shares close, at 15:45 F&O.
- **Words** show the clock of the user ("until 2:30 AM"). An index level or a biggest move that could not be read is left out.
- **Special sessions** use the same switches, "open" and "close". They are announced an hour before, at the start and at the end.
- **No duplicates:** one `dedupe_key` per market, moment and day. `send-push` looks a repeat up under the category it was stored with; before, it asked for `market_session` while the row said `market_open`, so a repeated run was sent again.
- **New accounts** get opening and closing of the markets they chose, commodities off.

### Muhurat trading and other special days

ZeroStake has no code for Muhurat trading: its server sends a list with date, opening and closing time per market, and a special day is one more line in it. We do the same. Enter the day in **Admin → F&O → Special sessions** as soon as the exchange announces the time (for 2027 the date is 29 October, the time was not announced yet in December 2026). From then on the app, the orders, SIPs, price alerts, the order jobs and the messages treat the market as open in that hour. Expiry dates, settlement and after-market orders keep counting full trading days.

New York half days until 2028 and the commodity evenings of 2027 are built into `_shared/tradingCalendar.ts`; a line in the table replaces them.

Removed: the push an app sent to itself after its own trade (the same fill came two or three times), "renew now" messages for plans that renew by themselves, and the second notification section in Settings.

- An app that is open shows an event once, whether it comes from the screen or as a push (`src/lib/notificationEcho.ts`).
- The app asks for permission when the user switches something on, not at the start.
- **State on 26 December 2026:** live on the own project, not on Lovable Cloud. For the market messages the table `special_sessions` and the functions are live on the own project since that day; the messages themselves are still off, because `20261226110000_market_messages_on` is not applied and `notify-market-sessions` still has the gateway's login check on. The own project has no `FIREBASE_SERVICE_ACCOUNT_JSON` (checked again on 26 December), so it writes inbox messages but sends no push. Both backends hold the same device tokens: before that key is set, switch the same jobs off on Lovable Cloud.

## Push [REPO][LIVE cron on Lovable Cloud]
Pipeline: pg_cron → notify-* function (cronGuard) → keyset-paged targeting RPC (`notif_eligible_devices`, mover/portfolio/milestone RPCs, `market_session_due_users`) → `createPushBatcher` → `send-push` batch (≤50 items, service role) → FCM.

| Job | Schedule (UTC) |
|---|---|
| notify-market-sessions-weekday-window | */5 3-22 * * 1-5 (own project, once switched on: `notify-market-sessions`, */5 2-21 * * *) |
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

Open: the Resend delivery webhook is not connected, so "delivered" is never recorded (needs a webhook and its signing secret); welcome email not live-tested.

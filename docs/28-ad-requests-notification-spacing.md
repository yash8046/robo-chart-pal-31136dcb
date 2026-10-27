# Ad requests and notification timing — 2026-10-27

## Changes
- Removed boot-time native home/detail warming and boot App Open warming.
- Interstitial/rewarded preparation is on an eligible display/opt-in request, shared in flight. No automatic refill on dismissal or failure. Paid opt-in rewarded access and banner lifecycle remain unchanged.
- Android App Open loads require signed-in, foreground, unsuppressed, enabled policy. No background warming, dismissal refill or timer retry loop. Failed loads back off until an eligible lifecycle request. iOS mirrors eligibility and removes dismissal refill; SDK readiness/ATT order preserved.
- India stock midday is explicitly 12:20 PM IST in the deployed session function and Settings shared rule, replacing the calculated 12:22. Five-minute session job and existing two-minute matching tolerance remain unchanged; transport/device arrival may be later.
- Existing stock-digest job rescheduled to 12:35 PM / 9:35 PM IST weekdays (same two runs). Existing crypto-movers job rescheduled to 8:40 AM / 12:40 PM / 4:40 PM / 8:40 PM IST daily (same four runs). Crypto selection hour map changed with it to avoid skipped pushes. Noon/9 PM crypto session summaries remain at their existing times; portfolio/watchlist jobs unchanged. No new recurring work or increased cadence.

## Evidence
- Existing notification records confirmed 9 PM US market and crypto-wrap messages at the same minute, plus a crypto mover run. Noon crypto summary and a 12:15 stock/watchlist overlap also observed; 12:20 stock summary already qualified under the former midpoint tolerance but Settings used 12:22.
- 18 targeted Vitest tests passed: demand request counts, no dismissal refill, concurrent preparation, premium rewards, banners/native lazy cards, midpoint/schedule values and native bundle guard.
- Both modified notification functions deployed. Existing job 74 read back `5 7,16 * * 1-5`, job 160 `10 3,7,11,15 * * *`; secure commands preserved by rescheduling only.
- Ordinary-user invocation of scheduler-only session dry run returned 401; no bypass or weakening of cron authentication attempted. Live privileged dry-run targeting not verified.
- Preview compilation clean. Native Java/Swift compile tooling and physical-device ad delivery checks unavailable. Reduced source request triggers are not a measured production request/revenue improvement. Native changes require a rebuilt store app; scheduled timing changes are already live.

## Follow-up
Observe next real dispatch windows and verify a rebuilt Android/iOS release for cold start, quick resume, opt-in rewards, banners, no-fill/backoff and actual request counts. Provider, connectivity and OS batching can still deliver separately dispatched notifications together. No real push was sent solely as a test.
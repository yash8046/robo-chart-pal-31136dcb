# Roadmap

- [x] Gate scheduler-only functions (cron secret), verify real cron run
- [x] Lock email-queue functions; retire legacy double-charge buy overload
- [ ] Server trade path: server prices + atomic cash/position RPCs (stocks, crypto, SIP sell, bracket, limit fill)
- [ ] Switch app to server trade path; test
- [ ] Block direct client writes to balance/positions/trades; non-negative available-cash invariant
- [ ] Negative-cash accounts: full trace + dry-run correction report (no data change until approved)
- [ ] Credit history: record daily/monthly resets so reconciliation works

## Trade engine status
- [x] Server trade path built and tested (rejections, tiny real buy/sell, double-click, parallel sells, order reserve/cancel)
- [x] Web app switched to server path (stocks, crypto, crypto orders, SIP sell, cash reward, starting balance)
- [ ] Block direct balance/holding edits — ready in docs/pending-lock-direct-trade-writes.sql; waits on: build 57 (v5.7) live in stores + minimum_supported_build set to 57
- [ ] Repair two negative-cash accounts — waits on: user's choice

## Engineering handbook (docs/)
- [x] Batch 1: 00, 01, 02 (+ inventory/files.csv), 17
- [x] Batch 2: 03, 04, 05
- [x] Batch 3: 06–10
- [x] Batch 4: 12–16 written (11 still KI-10 section only — full security audit in Batch 5)
- [x] Batch 5: verification + coverage report (docs/18)
- [x] KI-13 fixed (migration 0009), tested anon/forged/admin
- [x] KI-14 fixes applied (migration 0010) and tested
- [ ] KI-14 follow-ups — waits on: next real Play purchase/reconcile, next daily cron runs, a second (non-admin) test account

- [x] Financial news feed (News tab, ingest every 30 min, hourly cleanup)

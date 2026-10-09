# Roadmap

- [x] Gate scheduler-only functions (cron secret), verify real cron run
- [x] Lock email-queue functions; retire legacy double-charge buy overload
- [ ] Server trade path: server prices + atomic cash/position RPCs (stocks, crypto, SIP sell, bracket, limit fill)
- [ ] Switch app to server trade path; test
- [ ] Block direct client writes to balance/positions/trades; non-negative available-cash invariant
- [ ] Negative-cash accounts: full trace + dry-run correction report (no data change until approved)
- [ ] Credit history: record daily/monthly resets so reconciliation works

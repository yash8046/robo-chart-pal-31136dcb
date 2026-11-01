# Roadmap

## Replay local-first repair
- [ ] Local execution, debounced version-checked sync, and owner/day-scoped reload recovery
- [ ] Persistent chart, incremental candles, truthful volume and responsive replay controls
- [ ] Historical date/provider evidence and calendar states
- [ ] Regression tests, authenticated offline replay flow, phone layout, and final evidence report

## F&O build pack (phases 01–04) — done
- [x] 01 GTT: gtt_orders migration + flags + wake-on-demand cron, `gtt` API, `gtt-eval` evaluator, trade ticket GTT + OCO, Orders GTT section — API verified live (create/list/modify/cancel, OCO)
- [x] 02 AMO: fno_orders AMO columns + flags, place_limit amo parking, modify_amo, `amo-release` cron — verified live (park → modify → cancel, funds released)
- [x] 03 Chart replay: setup flow + plan caps + real dataset pipeline already existed; repaired skipped 0034 migration (columns + daily ingest cron); added on-chart entry/exit markers with P&L badges
- [x] 04 Live fill: executions + processed_executions + Realtime publication + idempotent recording in fno_commit_order_account + useFnoRealtime client hook

## Open (blocked on timing/environment, not code)
- Live GTT trigger during market hours (evaluator skips when closed) — verify next session
- AMO release at 09:12 IST next trading day — verify next session
- Realtime fill delivery on installed Android device

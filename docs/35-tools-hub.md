# Tools hub

Additive Tools routes replace the Backtest navigation label; `/backtest` redirects to `/tools`. Custom and template-only backtests reuse the existing worker, result charts and CSV export. F&O uses underlying Yahoo history, explicitly labelled—not historical option fills. Select a longer range when fewer than 80 candles are available.

## Journal
Owned `tool_closed_trades` projections capture stock/crypto closes and durable F&O closes. Legacy entry/risk data remains unavailable rather than inferred. New server closes record entry allocations, holding dates, loan repayment and funding. Notes, reflections and 20-tag caps are database-enforced; screenshots remain owner-private with short-lived signed URLs. Day journals, review inbox, statistics, closed-trade P&L curve, day heatmap and tag/setup/symbol breakdowns are available.

`journal-review` checks paid entitlement, AI kill switch, quota and credits; it streams structured Gemini 3.1 Flash Lite observations from owned records. Credits are consumed after successful output. Shared daily-capped journal XP and AI XP are wired. Paid AI output has not been exercised end-to-end because the requesting account is Free; rejection is verified.

## Custom margin
`custom_margin_enabled` is registered in existing admin switches and intentionally remains **disabled** pending paid-account order-flow/device validation. Settings are clamped and stored by `save_custom_margin`, with before/after records visible under Security & Audit → Margin audit. New stock/crypto orders snapshot settings; authoritative market, limit and bracket fills share loan/collateral accounting. F&O entry and foreground/background order workers use the server-owned override and pending orders retain their placement margin snapshot. Replay is unchanged.

Rollback-only deployed PostgreSQL assertions passed: 5x debit and principal, partial/final closes, pro-rated unpledge fees, entry journal allocations, limit snapshots, duplicate guards, crypto fill/repayment, equity bracket single debit/OCO and 20-tag rejection. No test trades remain. Paid save/reset/clamp and native leveraged order UX remain unverified, so the switch stays off.

## Breadth / cost
`tools-breadth` is authenticated and rate-limited. A service-only lease deduplicates complete-universe requests, then stores one three-minute aggregate bucket. Yahoo requests use 20-symbol batches; crypto uses one Binance 24h batch, with the same 95-pair bundled fallback as the app when its remote catalog is empty. Missing/timestamp-invalid quotes are unavailable, not unchanged. Source timestamps and stale/closed status remain visible. The line is accumulated sampled net breadth, not exchange-certified breadth.

Measured configured coverage at verification: Stocks 488/518, F&O 223/223, Crypto 87/95. The initial daily-source snapshots were correctly marked stale; subsequent Yahoo refreshes use 5-minute source bars. Active-session upper estimate before retries: 26 Yahoo calls per stock refresh, 12 per F&O refresh, one crypto call per refresh, shared across users. At 3 minutes: approximately 3,250 stock calls and 1,500 F&O calls per 375-minute session if continuously viewed; 480 crypto calls/day. No requests are generated without viewers, and closed markets retain existing snapshots. One aggregate write/refresh, bounded 150-row API history; retention cleanup and memory caching can be added only if measured usage requires them.

## Deployment and verification
Applied migrations 0028–0033. Deployed `tools-breadth`, `journal-review`, `fno-paper`, `fno-check-orders`; retain existing expiry schedules. Uses existing server environment values and `LOVABLE_API_KEY`; no client secrets or new paid cache service.

61 targeted tests passed (tools, F&O orders/worker/replay, chart types, model policy, equity bracket). Signed-in browser verified hub/redirect, day-journal save/reload, template-only crypto run/results, F&O selection and range error, three-market breadth, Free margin gate, admin audit button and 393px hub with no overflow/page errors. Paid AI/margin flows and physical native verification remain outstanding; no claim that these were tested.
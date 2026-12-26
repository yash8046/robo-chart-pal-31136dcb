# Tools hub

Additive Tools routes replace the Backtest navigation label; `/backtest` redirects to `/tools`. Custom and template-only backtests reuse the existing worker, result charts and CSV export. F&O uses underlying Yahoo history, explicitly labelled—not historical option fills. Select a longer range when fewer than 80 candles are available.

## Basket Orders
`/tools/baskets` keeps up to 5 named baskets with 10 orders each: NSE shares, futures and options together. Pro and Elite; the quick basket on the option chain is free with 3 legs. Baskets are found with the F&O search (B and S buttons) and sent with one swipe. While the market is closed the orders are queued. An expired contract must be removed first. There is no intraday product for F&O on the server, so there is no such choice.

## Journal
Owned `tool_closed_trades` projections capture stock/crypto closes and durable F&O closes. Legacy entry/risk data remains unavailable rather than inferred. New server closes record entry allocations, holding dates, loan repayment and funding. Notes, reflections and 20-tag caps are database-enforced; screenshots remain owner-private with short-lived signed URLs. Day journals, review inbox, statistics, closed-trade P&L curve, day heatmap and tag/setup/symbol breakdowns are available.

`journal-review` checks paid entitlement, AI kill switch, quota and credits; it streams structured Gemini 3.1 Flash Lite observations from owned records. Credits are consumed after successful output. Shared daily-capped journal XP and AI XP are wired. Paid AI output has not been exercised end-to-end because the requesting account is Free; rejection is verified.

## Ticker tape
`/tools/ticker-tape` controls the strip above Stocks and F&O: on or off, auto-scroll with five speeds, three sizes, which indices and metals are shown and whether the watchlist follows. A live strip on the page shows every change at once. Pro and Elite can add up to 12 stocks (NSE, BSE, US) and coins, drag them into order (or use the arrow keys on the grip) and remove them; they come before the indices. F&O contracts are left out because they expire.

Everything is kept on the device (`app_ticker_tape:v3`) and read by `lib/tickerTape.ts`, which also takes over what earlier versions saved. Prices: `useIndexQuotes` for indices (exchange stream) and metals (Yahoo, every 15 seconds), the shared live store for own symbols (every 5 seconds while the app is in front). India sees metals per gram in rupees, the US per ounce in dollars.

## Custom margin
`/tools/margin` shows one example order as a bar (what you pay, what is borrowed) above the values of the chosen market. Leverage, interest and the F&O margin have a slider and a number field; pledge charges only the field. Free and Basic see the example at 4× and the plans.

`custom_margin_enabled` is on for the main project (seen on 26 December 2026). The order flow with a paid account on a device has not been checked, see below. Settings are clamped and stored by `save_custom_margin`, with before/after records visible under Security & Audit → Margin audit. New stock/crypto orders snapshot settings; authoritative market, limit and bracket fills share loan/collateral accounting. F&O entry and foreground/background order workers use the server-owned override and pending orders retain their placement margin snapshot. Replay is unchanged.

Rollback-only deployed PostgreSQL assertions passed: 5x debit and principal, partial/final closes, pro-rated unpledge fees, entry journal allocations, limit snapshots, duplicate guards, crypto fill/repayment, equity bracket single debit/OCO and 20-tag rejection. No test trades remain. Paid save/reset/clamp and native leveraged order UX have not been verified with a real account.

## Breadth / cost
`tools-breadth` is authenticated and rate-limited. A service-only lease deduplicates complete-universe requests, then stores one three-minute aggregate bucket. Yahoo requests use 20-symbol batches; crypto uses one Binance 24h batch, with the same 95-pair bundled fallback as the app when its remote catalog is empty. Missing/timestamp-invalid quotes are unavailable, not unchanged. Source timestamps and stale/closed status remain visible. The line is accumulated sampled net breadth, not exchange-certified breadth.

Measured configured coverage at verification: Stocks 488/518, F&O 223/223, Crypto 87/95. The initial daily-source snapshots were correctly marked stale; subsequent Yahoo refreshes use 5-minute source bars. Active-session upper estimate before retries: 26 Yahoo calls per stock refresh, 12 per F&O refresh, one crypto call per refresh, shared across users. At 3 minutes: approximately 3,250 stock calls and 1,500 F&O calls per 375-minute session if continuously viewed; 480 crypto calls/day. No requests are generated without viewers, and closed markets retain existing snapshots. One aggregate write/refresh, bounded 150-row API history; retention cleanup and memory caching can be added only if measured usage requires them.

## Deployment and verification
Applied migrations 0028–0033. Deployed `tools-breadth`, `journal-review`, `fno-paper`, `fno-check-orders`; retain existing expiry schedules. Uses existing server environment values and `LOVABLE_API_KEY`; no client secrets or new paid cache service.

61 targeted tests passed (tools, F&O orders/worker/replay, chart types, model policy, equity bracket). Signed-in browser verified hub/redirect, day-journal save/reload, template-only crypto run/results, F&O selection and range error, three-market breadth, Free margin gate, admin audit button and 393px hub with no overflow/page errors. Paid AI/margin flows and physical native verification remain outstanding; no claim that these were tested.
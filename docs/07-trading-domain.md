# 07 — Trading Domain

> Written in October 2026 and corrected in December 2026. Current overview: [ARCHITECTURE.md](ARCHITECTURE.md). Amounts are stored in the currency of the account (rupees), also for US shares and crypto.

## Model
Virtual (paper) money only. Per user and market: `portfolio_balance` (`balance`, `locked_balance` reserved for pending orders). Holdings: `paper_positions`. History: `paper_trades` (price, quantity, total, pnl, charges, charges_breakdown, net_amount). Crypto prices are USD from Binance, converted to INR with a live rate; Indian stocks need `.NS`.

## Server trade path [REPO][LIVE-tested 2026-10]
`src/lib/paperTradeApi.ts` → `paper-trade` function. Actions: `stock_market`, `stock_close`, `stock_bracket`, `stock_fill_order`, `crypto_market`, `crypto_close`, `crypto_place_order`, `crypto_fill_order`, `sip_sell`.

The function:
1. Authenticates the user.
2. Fetches the price itself (Yahoo for stocks; Binance `ticker/24hr` with `data-api.binance.vision` fallback; price must be > 0 and fresh ≤ 60 s). Client-sent prices are ignored. Unknown symbol → 400; no fresh price → 503.
3. Checks market hours for stocks.
4. Calls a service-role-only RPC (`pt_market_buy_v2`, `pt_market_sell_v2`, `pt_crypto_place_order`, `pt_crypto_fill_order`, `pt_crypto_cancel_order`, `place_bracket_order`, `execute_bracket_leg`, `sell_sip_units`).

## Invariants and how they are enforced
| Invariant | Mechanism |
|---|---|
| No fake prices | Server price fetch; RPCs not executable by clients |
| Cash ≥ 0 / free cash = balance − locked | RPC locks `portfolio_balance … FOR UPDATE`, checks free cash before buy |
| Can't sell more than held | `pt_market_sell` sums long positions under lock, FIFO reduce/delete. Only an intraday market sale on the own project may go beyond that and opens a short; a delivery sale is refused |
| Shorts | Opening one reserves 25% margin and takes only the charges, the sale is not paid out. A buy closes the short first: cash changes by its profit or loss and the charges, and the margin is free again. Only shares beyond the short are paid for. Closing is always possible |
| Idempotency (double tap / retry) | Client supplies a trade id; inside the lock, an existing `paper_trades.id` returns `result: duplicate` without moving money (`0006_server_trade_engine.sql`) |
| Concurrent orders | Row lock serialises per user+market; parallel closes test → one success [LIVE] |
| Limit orders reserve cash | `locked_balance` increased on place, released on cancel/fill. Stock, crypto, F&O and SIP buys and every "available" amount on screen use balance minus reserved cash |
| F&O uses the same cash | An F&O commit adds its change to `balance` and sets `locked_balance` to `pt_expected_lock` (waiting orders, shorts, F&O margin). A settled F&O loss may take `balance` below zero |
| Charges | `_shared/tradingCharges.ts` (mirrors `src/lib/tradingCharges.ts`, covered by `tradingCharges.test.ts`) |

## Known gaps
- KI-1: waits for the release of migration `20261223130000_close_client_writes.sql`.
- Delisted crypto: pairs in `BREAK` status on Binance yield 503; such positions were closed at last known price (2026-10). Re-check `exchangeInfo` periodically.

## Reconciliation queries
```sql
-- cash invariant
select * from portfolio_balance where balance < 0 or locked_balance < 0 or locked_balance > balance;
-- reserved cash vs waiting orders, shorts and F&O margin (own project)
select user_id, locked_balance, pt_expected_lock(user_id) expected
from portfolio_balance where market='stock' and locked_balance <> pt_expected_lock(user_id);
```
`reserved_amount` / `status` column names: confirm in `types.ts` before running [UNVERIFIED].

## SIP
`sip-cron` buys through `execute_sip_allocation`; emails via `send-sip-*`. Failure emails use a per-cycle idempotency key; confirmation/execution still day-based (KI-5).

- **When a plan buys:** `sipMayRunNow()` (`supabase/functions/_shared/market/sipRun.ts`), used by the app and by `sip-cron`. A plan with a later date buys on that date and not when it is created. If the app asks too early, the answer is `result: "scheduled"`.
- **Dates and hours** come from the shared calendar, also in `src/lib/sipSchedule.ts`. There is no holiday list of its own.
- **Creating:** one popup, `src/components/SipCreateModal.tsx`, on the stock page, the crypto page and the SIP page. **Selling:** `src/components/sip/SipSellDialog.tsx`, on the stock page and in the portfolio; it sells through `paper-trade`, or places a limit order while the market is closed.
- Tests: `src/test/sipLogic.test.ts`, `src/test/sipPopup.test.tsx`.

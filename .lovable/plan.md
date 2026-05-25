## Goal

Add a lightweight, broker-style charges layer to paper trading (Indian stocks, US stocks, crypto, SIP) and rebuild Unrealized / Realized / Net P&L so they include fees end-to-end. All numbers stay in INR (existing rule).

## 1. Central fee service — `src/lib/tradingCharges.ts` (new)

Single source of truth. Pure functions, no state, fully tested:

- `calculateCharges({ market, mode, side, notional })` → `{ brokerage, exchange, gst, slippage, total, breakdown[] }`
  - `market`: `'in_stock' | 'us_stock' | 'crypto'`
  - `mode`: `'regular' | 'sip'`
- `calculateRealizedPnL({ qty, avgBuy, sellPrice, buyCharges, sellCharges })`
- `calculateUnrealizedPnL({ qty, avgBuy, currentPrice, market, side })` — subtracts an *estimated exit charge* at current price.
- `estimateExitCharges(market, notional)` — convenience for unrealized math and confirmation screens.

Rate table (kept tiny and editable in one place):

```text
IN stock regular : brokerage 0.03% + exchange 0.02% + GST 18% on brokerage,  min ₹1
US stock regular : platform   0.05% + SEC          0.01%,                     min $0.10 (→ INR via existing rate)
Crypto regular   : trading    0.10% + spread       0.05%
IN stock SIP     : flat       0.01%, min ₹1
Crypto SIP       : flat       0.03%
```

All percentages applied to order notional; rounded to 2 dp INR.

## 2. Schema additions

Migration on `paper_trades` and `paper_positions` so calculations survive across sessions/devices.

`paper_trades` (add nullable, default 0):
- `charges numeric`               — total fees on this fill
- `charges_breakdown jsonb`       — `{brokerage, exchange, gst, slippage}`
- `net_amount numeric`            — debit (buy) or credit (sell) after charges
- `realized_pnl numeric`          — for sells: net of buy+sell charges
- `mode text default 'regular'`   — `'regular' | 'sip'`

`paper_positions` (add):
- `total_buy_charges numeric default 0` — accumulates buy-side charges paid on remaining qty (weighted with partial sells)

No RLS changes — existing user-scoped policies cover both.

## 3. Trade execution updates

`src/stores/tradingStore.ts` and `src/stores/cryptoStore.ts`:
- On **buy**: compute charges via `calculateCharges`, debit `notional + charges` from balance, store on trade, add `charges` to the position's `total_buy_charges`, keep weighted-average entry price logic (already present; just verify partial-sell preserves average).
- On **sell**: compute sell charges, credit `notional − charges`, compute realized P&L = `(sell − avgBuy) * qty − proRataBuyCharges − sellCharges`, persist on trade row, subtract pro-rata buy charges from the position on partial sells, fully clear on full sells.
- All charge math goes through the central helper — no inline percentages in stores.

SIP execution (`supabase/functions/sip-cron` + `src/lib/sipEngine.ts`):
- Pass `mode: 'sip'` when calling shared charge logic (mirror the helper on the edge function or read the same constants).
- Persist `mode='sip'` and `charges` on the resulting `paper_trades` row.

## 4. UI

Order confirmation sheets (`TradeBottomSheet`, `CryptoTradeBottomSheet`, `TradePanel`, `CryptoTradePanel`):
- New rows: **Order Value**, **Estimated Charges** (tap to expand breakdown), **Total Debit / Credit**, **Est. P&L impact** (sells only).

Portfolio surfaces (`PortfolioSummary`, `Positions`, `CryptoPositions`, `PortfolioPerformanceSection`, `Portfolio.tsx`):
- 2x2 grid extended to show **Total Charges Paid** alongside Invested / Current / Unrealized / Realized.
- Green/red coloring already exists — reuse tokens.

Transaction history (`TradeHistory`, `CryptoTradeHistory`):
- Add columns/rows for Charges, Net Amount, Realized P&L (sells).

## 5. Edge cases

- Partial sell: pro-rata buy charges = `total_buy_charges * (soldQty / positionQty)`; remainder stays on the position.
- Fractional crypto: all math in `number` already; ensure rounding only happens on display, not on persisted values.
- Zero qty / very small trades: enforce minimum fee per the rate table.
- Negative P&L after fees: allowed and shown in red — no clamping.
- Rapid SIP / offline retry: charge calc is deterministic from `(notional, market, mode)`, so retried executions produce identical rows; idempotency already enforced by SIP cron.

## 6. Performance

- Charge helper is pure + memoizable; called per render only on confirmation screens.
- Aggregates (total charges paid, realized P&L) computed once in selectors over the trades array, memoized in the existing zustand stores.
- No new network calls — all data already loaded with positions/trades.

## 7. Test coverage

Add `src/test/tradingCharges.test.ts` covering: IN stock min-fee, US stock USD→INR, crypto spread, SIP discounts, partial-sell pro-rata, realized vs unrealized parity.

## Out of scope

- Real tax compliance (STT/STCG/LTCG, TDS, stamp duty) — explicitly avoided per the prompt.
- Changing the credit/subscription system.
- Migrating historical trades (old rows keep `charges = 0`; portfolio totals just start accumulating from rollout).

## Technical notes

- New file: `src/lib/tradingCharges.ts`
- Migration: `paper_trades` + `paper_positions` columns above
- Modified: `src/stores/tradingStore.ts`, `src/stores/cryptoStore.ts`, `src/lib/sipEngine.ts`, `supabase/functions/sip-cron/index.ts`, `src/components/TradeBottomSheet.tsx`, `src/components/CryptoTradeBottomSheet.tsx`, `src/components/TradePanel.tsx`, `src/components/CryptoTradePanel.tsx`, `src/components/Positions.tsx`, `src/components/CryptoPositions.tsx`, `src/components/PortfolioSummary.tsx`, `src/components/TradeHistory.tsx`, `src/components/CryptoTradeHistory.tsx`, `src/pages/Portfolio.tsx`
- New test: `src/test/tradingCharges.test.ts`

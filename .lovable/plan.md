# SIP Sell — Unified Pipeline + Dedicated Sell Dialog

## Goals
1. Drop the parallel `sip_sell_orders` pipeline. Route SIP sells through the existing `limit_orders` table + `execute-limit-orders` edge function.
2. Build a brand-new `SipSellDialog` showing live unit/percentage selection with FIFO cost-basis preview, P/L, and remaining state — not the stock sell popup.
3. Keep behaviour identical for market-open (immediate execute) vs market-closed (queue) flows, using the same scheduler that drives limit orders.

---

## Backend changes

### 1. Migration — extend `limit_orders`
- Add nullable columns:
  - `order_kind text` (`'limit' | 'sip_sell'`, default `'limit'`)
  - `sip_holding_id uuid references public.sip_holdings(id) on delete cascade`
  - `cost_basis_inr numeric` (FIFO cost of the units at queue time, for accurate realized P/L recording)
- Index on `(user_id, order_kind, status)`.
- Backfill: copy `sip_sell_orders` rows into `limit_orders` with `order_kind='sip_sell'`, `side='sell'`, `order_type='limit'`, `status` mapped, `quantity`, `limit_price`, `metadata = jsonb_build_object('migrated_from','sip_sell_orders')`.
- Mark `sip_sell_orders` as deprecated (keep table for now, stop writes).

### 2. RPC — `queue_sip_sell_order(holding_id, quantity, limit_price)`
- Validates ownership, units available, market-open / closed semantics handled by caller.
- Computes FIFO cost basis from `sip_transactions` for the sold quantity.
- Inserts into `limit_orders` with `order_kind='sip_sell'`, `side='sell'`, `symbol`, `yahoo_symbol`, `stock_name`, `quantity`, `limit_price`, `cost_basis_inr`, `status='pending'`, `time_in_force='GTC'`.

### 3. RPC — `fill_sip_sell_order_v2(order_id, fill_price)`
- Wraps existing `fill_sip_sell_order` logic but reads from `limit_orders`.
- Updates `limit_orders.status='filled'`, `executed_price`, `executed_at`, `filled_quantity`, decrements `sip_holdings`, credits `portfolio_balance.cash_inr`, writes `sip_transactions` (`type='sell'`, realized_pnl = proceeds - cost_basis_inr).

### 4. `execute-limit-orders` edge function
- Extend the query loop to include `order_kind in ('limit','sip_sell')`.
- For `sip_sell` rows: identical price-check logic (live ≥ limit_price for sell), 15-min stabilisation buffer for stocks already exists, crypto fills anytime. On match call `fill_sip_sell_order_v2`.
- Reuse retry, holiday, timezone, market-open helpers already there.

### 5. `sip-cron`
- Remove `sip_sell_orders` processing block. Keep only SIP buy/contribution logic.

---

## Frontend changes

### 1. New `src/components/sip/SipSellDialog.tsx`
- Props: `holding` (id, symbol, assetType, totalQty, avgPrice, totalInvested), `marketPriceInr`, `open`, `onClose`.
- Tabs / segmented control: **Units** | **Percent (25/50/75/100)**.
- State: `unitsToSell` (number). Percent buttons set `unitsToSell = totalQty * pct`.
- FIFO preview hook `useSipFifoPreview(holdingId, unitsToSell)` — calls a lightweight RPC `preview_sip_fifo_sell(holding_id, quantity)` returning `{ cost_basis, realized_pnl, realized_pct }`. Live recompute, debounced 80ms.
- Cards displayed:
  - **Holding summary**: symbol, name, market price, total units, avg price, invested, current value, unrealized P/L.
  - **Order builder**: units input + % chips, optional `limit_price` field (shown only when market closed; defaults to live price).
  - **Live preview**: units selling, gross sale value, cost basis (FIFO), expected P/L (₹ + %), remaining units, remaining invested, remaining unrealized P/L.
  - **Highlighted summary card** at bottom.
- Confirmation step (second screen inside same dialog) with the spec's wording + Cancel / Queue / Execute buttons.
- Success state inside dialog: queued vs executed messaging.
- Number animations via `framer-motion` `animate` on count-up; green/red colour tokens (`text-gain`, `text-loss`).

### 2. Hooks (`src/hooks/useSipData.ts`)
- Replace `useQueueSipSell` to call new RPC `queue_sip_sell_order`.
- Add `useSipFifoPreview`.
- Repoint `useSipSellOrders` and `useCancelSipSellOrder` to `limit_orders` filtered by `order_kind='sip_sell'`.

### 3. Replace `SipSellInlineButton` body
- Keep export + props (so Portfolio.tsx / StockDetailPage.tsx don't change).
- Internally just opens new `SipSellDialog`.

### 4. Order History
- Existing limit-orders list already renders `limit_orders`. Add a small badge "SIP" when `order_kind='sip_sell'`. No new screen.

---

## Technical notes
- FIFO source = `sip_transactions` rows with `type in ('buy','contribution')` ordered by `executed_at asc`, consume `quantity` cumulatively until target reached.
- `preview_sip_fifo_sell` is a read-only SQL function (STABLE, SECURITY DEFINER, scoped by `auth.uid()`).
- Cost basis recorded at queue time prevents drift if more SIP buys happen before fill.
- US-stock pricing stays in INR via existing FX rate path used in `SipSellInlineButton`.
- Realtime: keep current `limit_orders` channel; SIP rows flow through it automatically.

## Out of scope
- No new edge functions.
- No changes to limit-order placement UI.
- `sip_sell_orders` table is left in place (deprecated) and dropped in a later cleanup migration once backfill is verified.

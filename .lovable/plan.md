# Queued SIP Sell Orders

When market is closed, the SIP sell popup currently disables itself. Change that so the user can **queue a sell at the current displayed market price**. A cron job fills the queue once the market opens, exactly like normal limit orders.

## Behaviour

- **Crypto** — market is always open, so existing instant sell stays (no queue).
- **Indian stocks (.NS/.BO)** — queue allowed when NSE is closed. Fill window starts **15 min after open** (matches existing US-stabilisation pattern; here we apply it to NSE too, 9:30 AM IST onward).
- **US stocks** — queue allowed when NYSE/Nasdaq is closed. Fill window starts **15 min after open** (9:45 AM ET) — same buffer the existing US limit-order code uses.
- Fill rule: **execute at live market price if `live >= queued price`** (so user never gets less than the price they confirmed). Otherwise leave it queued and retry on the next cron tick.
- Queued orders show as a row in the SIP holdings card with a Cancel button. Holding qty is NOT reduced until fill (Groww-style).
- When filled: deduct from `sip_holdings`, credit cash, log in `sip_transactions`, send the existing fill notification, invalidate React Query caches via realtime.
- Holidays: queue stays open, just doesn't fill that day.

## Schema

New table `public.sip_sell_orders`:

```text
id              uuid pk
user_id         uuid (RLS: auth.uid())
holding_id      uuid → sip_holdings.id
symbol          text
asset_type      text  ('stock' | 'crypto')
quantity        numeric
limit_price     numeric  -- INR, captured at queue time
status          text     ('queued' | 'filled' | 'cancelled' | 'failed')
fill_price      numeric  null
filled_at       timestamptz null
cancelled_at    timestamptz null
last_attempt_at timestamptz null
last_error      text null
created_at      timestamptz default now()
```

RLS: owner read/insert/update; `service_role` ALL. GRANTs for `authenticated` + `service_role`.

New RPC `public.fill_sip_sell_order(_order_id uuid, _fill_price numeric)` (SECURITY DEFINER) — atomically:
1. Lock the order row, ensure status='queued'.
2. Validate `_fill_price >= limit_price`.
3. Call existing `sell_sip_units` logic (deduct holding, credit cash, insert sip_transactions row).
4. Mark order `filled`.

## Backend cron

Extend the existing `sip-cron` edge function (already runs every few minutes and knows market hours):

1. Read all `status='queued'` orders.
2. Group by symbol, fetch live price (Yahoo for stocks, Binance for crypto).
3. For each order: check market is **open** AND **≥15 min past open** for the order's region. Skip otherwise.
4. If `livePriceInr >= limit_price` → call `fill_sip_sell_order`. Otherwise update `last_attempt_at`.
5. Send the existing limit-fill notification via the same trigger.

No new schedule needed — sip-cron already runs on a Postgres cron schedule.

## Frontend

`src/components/SipSellInlineButton.tsx`:

- Replace the "Market Closed" disabled state with a **"Queue sell at ₹X"** primary action that inserts into `sip_sell_orders`.
- Subtitle becomes: "Will fill 15 min after {Indian/US} market opens at this price or higher."
- Add new hook `useQueueSipSellOrder()` next to `useSellSipUnits` in `useSipData.ts`.

`src/pages/Portfolio.tsx` SIP Holdings rows + `StockDetailPage.tsx` SIP Holdings card:

- New hook `useSipSellOrders()` (live via realtime).
- Show a small "Queued sell · {qty} @ ₹X · Cancel" pill under any holding that has a queued order.
- Cancel button → updates status to `cancelled`.

## Out of scope

- No partial fills (qty is fixed at queue time).
- No "good-till-date" expiry — orders stay until filled or cancelled. Can be added later if needed.
- Existing immediate-sell path during market hours is unchanged.

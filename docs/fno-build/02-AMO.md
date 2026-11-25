# 02 — AMO (After Market Orders)

Build a standard AMO: orders placed while the market is closed are **parked**, then **released** at
the next session's open by a cron. AMO is a lifecycle **on the existing order row**, not a new order
concept. Paper-only, server-validated. Reuse the existing order path, `trading_holidays`,
`tradePriceSafety`, idempotency, and feature flags.

## Reference (observed pattern — architecture only)
An order carries an `is_amo` flag; it is accepted only inside an AMO window (after close until the
next pre-open), parked, and released at the next session open after re-validation; it can be
modified/cancelled while parked, can be rejected at release (band/margin), and can expire.

---

## Phase 1 — Data model + migration
Extend the existing paper order table(s) (`limit_orders` and/or `fno_orders`):
```sql
alter table fno_orders add column is_amo boolean not null default false;
alter table fno_orders add column amo_status text
  check (amo_status in ('parked','released','rejected','expired','cancelled'));
alter table fno_orders add column amo_group_id uuid;      -- AMO bracket/cover sets
alter table fno_orders add column parked_session date;    -- the trading day it executes on
alter table fno_orders add column release_at timestamptz; -- next session pre-open/open
create index fno_amo_release_idx on fno_orders (amo_status, release_at)
  where amo_status = 'parked';
```
Add a config: `amo_window_open` (e.g. market close) and `amo_window_close` (next session pre-open,
~09:00 IST). AMO is accepted only when `now()` is inside `[amo_window_open, amo_window_close)`.

**Acceptance P1:** migration applies; the partial index exists; parked orders carry `release_at`.

## Phase 2 — API (extend `place-order` / order edge function)
```
POST place-order { ..., amo:true }
  - if market OPEN  -> reject with code 'amo_not_in_window' (UI should place a normal order instead)
  - if inside AMO window:
      compute release_at = next trading session open (skip trading_holidays),
      parked_session = that date,
      insert the order with is_amo=true, amo_status='parked', status='pending'
      -> { order_id, amo_status:'parked', release_at }
POST cancel-order { order_id }  -> allowed only while amo_status='parked'
POST modify-order { order_id, patch } -> allowed only while amo_status='parked'
```
Flags: `amo_enabled`; `amo_trading_kill` blocks new AMOs.

**Acceptance P2:** placing with `amo:true` while closed parks the order and returns `release_at`;
placing with `amo:true` while open is rejected; parked orders can be modified/cancelled; a released
order can't.

## Phase 3 — Release worker (cron `amo-release`)
Scheduled edge function firing at each trading session's pre-open/open (and a catch-up run).
```
1. select * from fno_orders where amo_status='parked' and release_at <= now();
2. for each parked order, RE-VALIDATE as if placed now:
     - instrument still tradable / not expired
     - price band / sanity vs the open price
     - available cash / margin (excluding other reserves)
3. pass -> place the real order via the order path (server prices it),
           set amo_status='released'. Push notification.
   fail -> set amo_status='rejected', last_reason=<why>. Push notification.
4. holiday/weekend: if today is not a real trading session, roll release_at to the next session
   (same reschedule pattern the limit-order watcher uses) and leave it parked.
5. stale: orders parked past a cutoff (config amo_max_parked_days, default 1 session) -> amo_expired.
```
Idempotency: the release carries `order_id` as the idempotency key so a double cron run can't place
twice.

**Acceptance P3:** an order parked overnight releases at the next open and becomes a live paper order;
a release that fails margin becomes 'rejected' with a reason; a weekend park rolls to Monday; a double
cron run does not double-place.

## Phase 4 — Client UI (your design system)
- **In `<FnoTradeSheet>`:** show an **AMO** order-type (or an "After-market order" toggle) **only when
  the market is closed** (reuse `tradePriceSafety`). When closed, AMO is the default; when open, hide
  it. Confirm → `place-order {amo:true}`. Show a note: "Parked — will be placed at next open
  (<release_at>)".
- **Orders tab (`<FnoOrders>`):** an "AMO (parked)" section — symbol, side, qty, order type, price,
  release_at, status; actions Modify / Cancel (only while parked). On release, the row moves to the
  normal open-orders list; on rejection, show the reason.
- Toasts on park/release/reject; respect `amo_enabled` / `amo_trading_kill`.

**Acceptance P4:** while the market is closed, the user places an AMO, sees it under "AMO (parked)"
with its release time, can cancel it; at open it releases (or is rejected with a reason). Mobile +
desktop, light + dark.

## Guardrails
- Paper-only; the server decides the window, release time, and re-validation.
- Re-validate at release (don't blindly place a stale order).
- Idempotent release (order_id key); holiday-aware rescheduling.

# 01 — GTT (Good Till Triggered) orders

Build a standard GTT: a stored trigger condition evaluated server-side against live price; when it
triggers, the real (paper) order is placed. Supports single-leg and OCO (two-leg). Paper-only,
server-evaluated. Reuse `_shared/idempotency.ts`, the existing order path, `trading_holidays`, and
feature flags.

## Reference (observed pattern — architecture only)
A GTT carries a trigger price + direction, a limit price + order type, a quantity, an expiry, and
OCO (two legs that cancel each other). It checks the position before placing exit legs, enforces a
per-user cap, and stops evaluating after an intraday cutoff / at expiry.

---

## Phase 1 — Data model + migration

Create `gtt_orders`:
```sql
create type gtt_type as enum ('single','oco');
create type gtt_dir  as enum ('above','below');
create type gtt_status as enum ('active','triggered','cancelled','expired','rejected');

create table gtt_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  group_id uuid not null,                 -- OCO legs share this; single = its own id
  gtt_type gtt_type not null,
  symbol text not null,
  yahoo_symbol text,
  segment text not null,                  -- 'fno' | 'cash'
  side text not null check (side in ('buy','sell')),
  trigger_price numeric not null check (trigger_price > 0),
  trigger_dir gtt_dir not null,
  limit_price numeric not null check (limit_price > 0),
  order_type text not null check (order_type in ('limit','market')),
  quantity int not null check (quantity > 0),   -- in lots for fno; shares for cash
  product text not null,                        -- 'cnc'|'mis'|'fno'
  status gtt_status not null default 'active',
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  triggered_at timestamptz,
  last_reason text
);
create index gtt_active_idx on gtt_orders (status, symbol) where status = 'active';
create index gtt_user_idx on gtt_orders (user_id, created_at desc);
alter table gtt_orders enable row level security;
create policy gtt_owner on gtt_orders using (user_id = auth.uid());
```
Caps: a config value `gtt_max_active_per_user` (default 20). Expiry cap: `expires_at <= now()+interval '1 year'`.

**Acceptance P1:** migration applies; RLS lets a user read only their rows; constraints reject
negative prices and >1-year expiry.

## Phase 2 — API (edge function `gtt`)
Server-authoritative. Validate every field server-side; never trust client-sent status.
```
POST /functions/v1/gtt
{action:'create', gtt_type, symbol, yahoo_symbol, segment, side, trigger_price,
                  trigger_dir, limit_price, order_type, quantity, product, expires_at,
                  // OCO: pass two legs
                  oco?: { upper:{trigger_price,trigger_dir,limit_price,order_type},
                          lower:{...} } }
  -> { group_id, gtt_ids:[...] }
  - rejects if active count >= gtt_max_active_per_user  (code 'gtt_cap_reached')
  - OCO: insert two rows sharing one group_id (typically upper=above, lower=below)

{action:'modify', gtt_id, patch:{trigger_price?,trigger_dir?,limit_price?,order_type?,quantity?,expires_at?}}
  -> { ok } | { error:'gtt_not_active' }   -- only 'active' GTTs are editable

{action:'cancel', gtt_id?|group_id?} -> { ok }   -- cancelling any OCO leg cancels the group

{action:'list'} -> { gtts:[{...}] }              -- the user's GTTs (active first)
```
Feature flag `gtt_enabled`; kill switch `gtt_trading_kill` blocks `create`/`modify`.

**Acceptance P2:** create single + OCO; modify an active one; cancel cancels the whole OCO group;
cap enforced; `list` returns only the user's GTTs.

## Phase 3 — Evaluator (cron `gtt-eval`)
A scheduled edge function every 15–30s during market hours (09:15–15:30 IST weekdays, skip
`trading_holidays`).
```
1. select * from gtt_orders where status='active' and expires_at > now();
2. batch-fetch LTP per distinct symbol from the market adapter (cached; honor freshness policy).
3. for each GTT: triggered = trigger_dir='above' ? ltp >= trigger_price : ltp <= trigger_price
4. if triggered:
     - exit-side guard (gtt_check_position_on): if side implies closing a position and no such
       position exists, cancel the GTT with last_reason='no_position' (don't place).
     - place the REAL order through the existing order path, passing idempotency key = gtt_id
       (so a cron re-run can't double-place). Server prices the fill.
     - set status='triggered', triggered_at=now(); if OCO, cancel the sibling leg(s) in the SAME
       transaction (status='cancelled', last_reason='oco_sibling_filled').
     - push a notification (reuse send-push).
5. reaper: update gtt_orders set status='expired' where status='active' and expires_at <= now();
```
Idempotency: wrap the place+status-update in one transaction keyed by gtt_id; use
`_shared/idempotency.ts` so overlapping cron runs are safe.

**Acceptance P3:** an `above` GTT fires when LTP ≥ trigger and places a paper order; its OCO sibling
auto-cancels; an exit GTT with no position cancels instead of placing; expired GTTs flip to expired;
re-running the cron immediately changes nothing (idempotent).

## Phase 4 — Client UI (your design system)
- **In `<FnoTradeSheet>`:** add `GTT` to the order-type segmented control. Fields: trigger price,
  trigger direction (Above/Below segmented), limit price, order type (Limit/Market), lots, expiry
  date (default +1 month, max +1 year). **OCO toggle** reveals a second leg (upper target + lower
  stop). Validate: trigger/limit > 0; for OCO, upper.trigger > lower.trigger. Confirm → `gtt create`.
- **Orders tab (`<FnoOrders>`):** a "GTT" section listing active GTTs — show symbol, side, trigger
  (dir + price), limit, qty, expiry, status; actions Modify / Cancel. OCO legs grouped as one card.
- Toasts on create/trigger/cancel; respect `gtt_enabled` / `gtt_trading_kill`.

**Acceptance P4:** user creates a single GTT and an OCO from the ticket; sees them in Orders;
modifies and cancels; on trigger the Orders row flips to "triggered" and a position/order appears.
Mobile + desktop, light + dark.

## Guardrails
- Paper-only; server evaluates and prices. Never place from the client.
- Per-user cap + expiry cap enforced server-side.
- Idempotent triggering (gtt_id key). OCO sibling cancel is atomic with the fill.

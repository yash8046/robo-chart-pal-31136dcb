# 04 — Live fill (real-time order-execution updates)

Push order fills to the client live — partial and full — updating filled qty, average price, and
status without polling. **On this stack, use Supabase Realtime** (Postgres changes) instead of a raw
websocket. Paper-only, server-authoritative, idempotent. Build this first after the UI shell: it
underpins the Positions/Orders UX for every other feature.

## Reference (observed pattern — architecture only)
Fills are pushed over a socket carrying `filled_qty`, `average_price`, `unfilled_qty`, and
`partial_fill` states, with an execution snapshot + a `processed_executions` dedupe table so a fill
is applied exactly once. We replace the socket with Supabase Realtime.

---

## Phase 1 — Data model + migration
```sql
-- orders table additions (fno_orders / limit_orders):
alter table fno_orders add column filled_qty int not null default 0;
alter table fno_orders add column remaining_qty int;         -- qty - filled_qty
alter table fno_orders add column avg_fill_price numeric;    -- VWAP of fills
-- status enum should include: 'pending','open','partially_filled','filled','cancelled','rejected'

create table executions (
  execution_id uuid primary key,          -- idempotency key
  order_id uuid not null references fno_orders(id),
  user_id uuid not null,
  qty int not null check (qty > 0),
  price numeric not null check (price > 0),
  snapshot_json jsonb,
  created_at timestamptz not null default now()
);
create index exec_order_idx on executions (order_id, created_at);
alter table executions enable row level security;
create policy exec_owner on executions using (user_id = auth.uid());

create table processed_executions (execution_id uuid primary key);  -- dedupe guard
```
Enable Realtime on `fno_orders` and `executions` (publication). RLS must restrict both to
`user_id = auth.uid()` so each client only receives its own rows.

**Acceptance P1:** migration applies; Realtime publication includes both tables; RLS blocks
cross-user reads.

## Phase 2 — Server fill application (idempotent)
Wherever a fill is produced (the order worker / fill engine), apply it in ONE transaction:
```
1. insert into processed_executions(execution_id) on conflict do nothing;  -- if 0 rows: skip (dup)
2. insert into executions(execution_id, order_id, user_id, qty, price, snapshot_json, ...);
3. update fno_orders set
     filled_qty    = filled_qty + :qty,
     remaining_qty = quantity - (filled_qty + :qty),
     avg_fill_price = (coalesce(avg_fill_price,0)*filled_qty + :price*:qty) / (filled_qty + :qty),
     status = case when filled_qty + :qty >= quantity then 'filled' else 'partially_filled' end
   where id = :order_id;
```
All quantities/prices are server-computed; the client never sends them. A fill can be partial
(multiple executions per order) until `filled_qty = quantity`.

**Acceptance P2:** applying two partial executions to a 75-qty order yields status
`partially_filled` then `filled`, with correct `filled_qty`, `remaining_qty`, and VWAP
`avg_fill_price`; re-applying the same `execution_id` is a no-op (idempotent).

## Phase 3 — Client Realtime subscription
```
- On entering F&O (or app init), subscribe via supabase.channel():
    .on('postgres_changes', {event:'*', schema:'public', table:'fno_orders', filter:`user_id=eq.${uid}`}, onOrder)
    .on('postgres_changes', {event:'INSERT', schema:'public', table:'executions', filter:`user_id=eq.${uid}`}, onExec)
- onOrder/onExec update the fnoStore: set filled_qty / remaining_qty / avg_fill_price / status on the
  matching order; recompute positions.
- RECONCILE on (re)connect: Realtime delivers deltas only, so on subscribe (and on reconnect) do ONE
  snapshot fetch of open orders + recent executions and merge, so a missed event can't leave stale
  state. Idempotent executions make re-merges safe.
- Unsubscribe on unmount.
```

**Acceptance P3:** place an order; without polling, the Orders/Positions rows show
`filled 20/75 @ ₹102.40` then tick to `filled 75/75`; killing and restoring the connection
re-syncs to the correct current state with no double-counting.

## Phase 4 — UI (your design system)
- **Orders tab (`<FnoOrders>`):** each order row shows status chip, `filled/total`, avg price,
  remaining; partial fills show a small progress indicator; updates animate via `AnimatedNumber`
  (text-gain/loss). Cancel available while open/partially_filled.
- **Positions tab (`<FnoPositions>`):** positions derive from fills; MTM/P&L update live as fills and
  prices arrive.

**Acceptance P4:** a partially-filled order visibly fills in steps in the UI, live; positions update
without a refresh. Mobile + desktop, light + dark.

## Guardrails
- Server computes and writes all fill fields; the client only reads (Realtime + reconcile fetch).
- Idempotent per `execution_id` (`processed_executions`); safe across retries/reconnects.
- RLS strictly per-user on `fno_orders` and `executions`.

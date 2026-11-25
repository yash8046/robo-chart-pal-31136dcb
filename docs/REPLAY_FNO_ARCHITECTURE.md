# Replay + F&O architecture — the scalable approach, and where Algo Insight already stands

**Bottom line:** the "scalable, optimized" approach you saw in the reference app is a set of
standard backend patterns — provider abstraction, server-authoritative pricing, cached snapshots
with freshness/degradation, idempotent writes, deterministic replay, and background workers. **Your
codebase already implements all of them.** Don't rebuild from scratch — that risks regressing a
solid base. Close the specific gaps listed at the end instead.

---

## 1. The scalable approach (patterns — provider-neutral)

1. **Data provider abstraction.** A thin adapter interface sits between "where data comes from" and
   the rest of the app, so you can swap synthetic → delayed → real feed without touching the UI.
2. **Server-authoritative pricing & ledger.** The client never sends a price or writes a balance;
   the server prices every fill and mutates the ledger. (Prevents cheating + keeps one source of truth.)
3. **Cached snapshots with a freshness policy.** Market snapshots are fetched once, cached, and
   served with age/stale/delayed/degraded metadata + a retry hint — so N clients don't hammer the
   source, and the UI can show "delayed/stale" honestly.
4. **Idempotent writes.** Every order/execution carries a unique id; the server dedupes so retries,
   double-taps, and cron races can't double-fill.
5. **Deterministic replay.** A replay session = (immutable dataset + an ordered list of actions).
   The ledger is a *pure function* of (initialCash, actions, dataset, cursor) — so it can be rebuilt,
   checkpointed, resumed, and verified exactly.
6. **Background workers.** A scheduled order-watcher fills pending limit/bracket orders; a settlement
   job closes expiries — both idempotent, both off the request path.
7. **Tiered, foreground-aware polling.** Clients poll at an interval that depends on plan (free vs
   pro) and app state (foreground vs background), with a degraded fallback under load.
8. **Modular decomposition.** Pricing, chain, orders, settlement, volatility, instruments, etc. are
   separate units — easy to test and scale independently.

---

## 2. What Algo Insight already has (with evidence)

| Pattern | Status | Where (on `lovable-sync`) |
|---|---|---|
| Provider abstraction | ✅ | `fno/adapter.ts` — `SourceAdapter`, `requireRights(adapter, policy)` |
| Freshness / caching policy | ✅ | `fno/model.ts` — `Policy { mode, refreshSeconds, memorySeconds, staleSeconds, maxAgeSeconds, delaySeconds, retentionSeconds }`, `DataResult` with `status: available \| degraded` + `freshness { ageSeconds, stale, delayed, marketClosed }` + `retryAfterSeconds` |
| Normalized snapshot + validation | ✅ | `fno/model.ts` `validSnapshot(...)` (rejects malformed, caps 20k contracts); `fno/normalize.ts`; `fno/pipeline.ts` |
| Server-authoritative pricing | ✅ | `options/quote.ts`, `options/ledger.ts`, `options/orders.ts` (fno-paper); client sends no price |
| Idempotency | ✅ | dedicated `_shared/idempotency.ts`; trade/order ids |
| Deterministic, versioned replay | ✅ | `replay/engine.ts` — `rebuildReplayLedger(initialCash, actions, dataset, cursor)`, dataset provenance (`version/date/source/permission/validatedAt`) |
| Isolated replay ledger | ✅ | `replay_sessions / replay_positions / replay_trades` separate from live |
| Background order worker | ✅ | `options/orderWorker.ts` (+ `fno-check-orders`) |
| Scheduled settlement | ✅ | `options/settlement.ts` (+ `fno-settle-expiries`) |
| Plan/capability gating | ✅ | `replay/access.ts`, `caps.maxSpeed/plan/advanced` |
| Modular decomposition | ✅ | `options/{chain,instruments,ledger,math,orders,orderWorker,quote,runtime,settings,settlement,volatility,strategy,aiFacts,catalogImport}.ts` |
| Black-Scholes pricing engine | ✅ | `options/math.ts` (price/greeks/IV), `options/volatility.ts` |

That is the scalable architecture. You are not missing the approach — you're missing **data and a
few wiring/scale details**.

---

## 3. The real gaps (close these; don't rebuild)

1. **Real data behind the adapter seam.** The `SourceAdapter` + `Policy` exist, but the only
   implementations are synthetic (replay fixtures) and the model-computed live chain. To get real
   option/underlying/OI data you implement ONE real adapter behind the existing interface — nothing
   else changes. This is the single unlock for "real" replay, OI, PCR, and Max Pain.
2. **Historical replay dataset pipeline.** Store immutable per-date dataset snapshots
   (`replay_datasets` keyed by trading_date) ingested from the real underlying feed, so replay runs
   on real past days instead of the 2 synthetic fixtures. Reuse `pipeline.ts` + `validSnapshot`.
3. **Snapshot cache table.** The `Policy` (refresh/stale/degrade) is defined; make sure live
   snapshots are persisted in a cache table and served per that policy, so many clients share one
   fetch. Add a `market_snapshots` table (underlying, kind, expiry, exchangeAt, payload, ingestedAt)
   with an index on (underlying, kind, expiry, ingestedAt desc).
4. **Open-interest source.** PCR / Max Pain / OI columns require an OI feed. Until a provider
   supplies OI, keep showing premiums + greeks and mark OI/PCR/Max Pain "unavailable" (never fake).
5. **Tiered, foreground-aware polling (client).** Read the chain/live quotes at
   `free_chain_poll_seconds` vs a faster pro rate, pausing/slowing when the app is backgrounded —
   driven by the existing feature flags. (Server already returns `retryAfterSeconds`; honor it.)
6. **Scale/retention details for growth:** partition/retention on `paper_trades` / `replay_trades`
   and `market_snapshots` (by date), indexes on hot query paths (user_id, created_at), and a TTL on
   cached snapshots per `retentionSeconds`. Only matters once traffic grows — the hooks are in `Policy`.

---

## 4. Recommendation

Keep the architecture. The highest-leverage work, in order:
1. Implement **one real data adapter** behind the existing `SourceAdapter` seam (unlocks real
   data + OI + real-history replay).
2. Add the **historical dataset ingestion** + **snapshot cache table**.
3. Wire **tiered client polling** to the freshness policy.
4. Then OI-derived features (PCR, Max Pain) light up automatically once the adapter provides OI.

Everything else (determinism, idempotency, server pricing, workers, settlement, modular pricing) is
already the scalable approach — reuse it, don't recreate it.

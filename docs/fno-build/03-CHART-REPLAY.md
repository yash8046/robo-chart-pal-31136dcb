# 03 — Chart replay (historical bar-replay trading)

You already have a deterministic replay engine (`_shared/replay/engine.ts`: `rebuildReplayLedger`,
`exactReplayBar`, `replayTimeline`, `REPLAY_SPEEDS`, `REPLAY_TIMEFRAMES`; sessions with
checkpoint/resume; isolated `replay_sessions/positions/trades`; plan caps via `replay/access.ts`).
This feature = **(a)** finish the UX workflow, **(b)** add the real historical-data pipeline so
replay runs on real past days instead of only the synthetic fixture. Do **not** rewrite the engine.

## Reference (observed pattern — architecture only)
Deterministic server replay: `catalog → dataset → session (start/checkpoint/resume)`, an isolated
virtual ledger, controllable speed, and the option chain priced per the cursor bar. The scalable
core: the ledger is a pure function, so only inputs (dataset + ordered actions) are stored.

---

## Phase 1 — UX workflow (`<ReplayWorkspace>` in the Replay tab)
Setup flow before playing:
1. **Mode:** Futures or Options (two cards).
2. **Date:** calendar limited to dates that have a dataset (disable others).
3. **Start time:** after a date, pick the intraday start — a time field (09:15–15:30 IST) OR the
   "rewind to any bar" scrubber — which sets the cursor. Default = session start.
4. **Instrument:** NIFTY / BANKNIFTY / FINNIFTY / stock (searchable).
5. **Options:** pick expiry → open the option chain → tap a strike (CE/PE) to select the contract.
   **Futures:** pick near/next/far.
6. **Start / Play.**

Chart + transport (reuse `ReplayChart`): candles + volume; timeframe pills; crosshair;
transport bar = rewind-to-bar · step back · play/pause · step forward · speed (`REPLAY_SPEEDS`,
capped by `caps.maxSpeed`) · bar counter (142/375) · date. Order row = Buy/Sell at the cursor with a
lots stepper (already present — keep). Positions summary = open MTM + realized + win rate + avg time.

**Acceptance P1:** a user picks Mode→Date→Start time→Instrument(+expiry/strike)→Play, trades at the
cursor, scrubs/steps/changes speed, and sees positions. Mobile + desktop.

## Phase 2 — On-chart fill markers
Draw entry/exit markers on `ReplayChart` at the bars where the ledger's actions occurred, with a
small P&L badge (e.g. "1 lot · +₹331.50"), using `--gain`/`--loss`. Source = the session's
`state.actions` (each has an `index`/bar). Use lightweight-charts series markers (or an overlay).

**Acceptance P2:** opening and closing a position in replay draws an entry marker and an exit marker
at the right bars with the P&L badge; markers update as you trade; no stray price lines.

## Phase 3 — Real historical dataset pipeline (the real gap)
Make replay run on **real** past days, not just the synthetic fixture.
```
replay_datasets  (immutable, shared across users)
  id text pk                -- e.g. 'in-YYYY-MM-DD-NIFTY'
  trading_date date · underlying text · interval_seconds int · version int
  contracts jsonb           -- OHLCV bars per contract (futures; options if a feed provides them)
  underlying_reference jsonb-- the timeline bar series (spot)
  source text · synthetic bool · validated_at timestamptz
  created_at timestamptz default now()
  unique (trading_date, underlying)
```
Ingestion job (scheduled or on-demand edge function `replay-ingest`):
```
1. for a (date, underlying): fetch historical intraday OHLC (1m/5m) from the market adapter
   (the same SourceAdapter seam — a real provider for history).
2. build a ReplayDataset: underlying_reference = the spot bars; futures bars ≈ spot (+ basis if the
   feed has it); OPTION bars = Black-Scholes of the spot bar per strike (reuse options/math.ts) OR
   the provider's option bars if available. (This mirrors the synthetic fixture, but with real spot.)
3. validate with validSnapshot / validateDataset; insert into replay_datasets (immutable).
4. the replay `catalog` action lists real datasets (synthetic only as a labelled fallback).
```
Keep the synthetic fixture as a clearly-labelled dev fallback when a date has no real dataset.

**Acceptance P3:** after ingesting a real date, that date is selectable and replays with real spot
candles; the option chain tracks the real underlying bar-by-bar (BS premiums); synthetic sessions are
labelled "Synthetic sample".

## Phase 4 — Tiered polling / plan caps (optional, scale)
Honor `caps.maxSpeed`/`plan` (already present). Client reads the chain/quotes at
`free_chain_poll_seconds` vs a faster pro rate, slowing when backgrounded (existing flags). Server
already returns `retryAfterSeconds` — honor it.

**Acceptance P4:** free vs pro speed/date caps apply; polling slows in background.

## Guardrails
- Don't rewrite the engine — it's already deterministic and correct.
- Datasets are immutable and shared (one per date+underlying); sessions store only actions.
- Server prices every fill at the cursor bar. Real data behind the existing `SourceAdapter` seam only.

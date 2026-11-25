# F&O Replay — fix prompt for Lovable (architecture + how-to, code-grounded)

Paste this into Lovable. It encodes a completed audit of the *current* code so you don't re-derive
it — implement the fixes in order, run the tests, and produce the final report. Do **not** rebuild
the app, add dependencies, or introduce a second replay engine. The replay engine is already pure
and reusable; most fixes are surgical.

## Stack (verified)
React + TypeScript + Vite + Capacitor (Android WebView) + Supabase (edge functions + Postgres +
RPC). Charts: lightweight-charts. State: React + react-query. Replay engine (pure, shared client +
server): `supabase/functions/_shared/replay/engine.ts`. Replay screen:
`src/components/replay/ReplayPanel.tsx` (also mounted by Charts F&O mode). Chart:
`src/components/replay/ReplayChart.tsx`. Server: `supabase/functions/fno-replay/index.ts` (actions
`catalog`/`dataset`/`start`/`checkpoint`/`resume`/`delete`), ingest: `fno-replay-ingest`. Historical
helpers: `_shared/replay/historical.ts`, calendar: `_shared/replay/calendar.ts`, sample data:
`_shared/replay/fixtures.ts`. DB: `replay_sessions`, `replay_datasets`.

## Verified root causes (from the audit — start here, don't re-investigate)
1. **"Replay bar is out of range"** was `ReplayClock.seek()` **throwing** (NOT the server — the
   server returns "Invalid replay cursor…"). It fired when a stale cursor was seeked on the
   *previous-dataset* clock in `applySession`/`openDay`, or at end-of-session (`cursor === N`).
   **Already fixed on `main`** (clamp `ReplayClock.seek()`/constructor to `[0, N-1]`; stop seeking
   the stale clock; clamp cursor on timeline change; `src/test/replayCursor.test.ts`). **Verify it,
   then build on it.**
2. **Not local-first / slow buy-sell / chart freeze:** `ReplayPanel` routes **every** `order`,
   `exit`, `seek`, `speed`, `timeframe`, and play/pause through the server `checkpoint`
   (`replayRequest` → `supabase.functions.invoke('fno-replay')`), with `pause()` + `busy` gating.
   So each action is a blocking network round-trip. This is the #1 thing to fix.
3. The ledger is **already computed client-side** (`rebuildReplayLedger(initialCash, actions,
   dataset, cursor)`), and `ReplayClock`/`exactReplayBar`/`visibleReplayBars`/`replayStatistics` are
   pure — so local-first needs no new engine, only moving the authority to the client.

---

## Target architecture (keep it; don't rewrite)
Single authoritative **client** replay state: `actions[] + initialCash + cursor + speed + timeframe
+ contractId`. Clear separation:
- Historical candle data (immutable `dataset`, fetched once from the server) →
- Replay cursor + `ReplayClock` (local) →
- `rebuildReplayLedger` (local, pure) → positions/P&L →
- `ReplayChart` (reads cursor + dataset) →
- Background, debounced persistence to the server (off the critical path).

The server stays ONLY for: `catalog`, `dataset` fetch, and background `checkpoint`/`resume`/`delete`.

---

## Phase B/C — Local-first execution (ReplayPanel.tsx) — the core fix
Make the critical path local; persist in the background. Pattern (see `docs/fno-build/05-REPLAY-LOCAL-FIRST.md` for the full code):
- Add `actions`/`initialCash` state; mirror `cursor/speed/timeframe/contractId` into **refs** so the
  debounced sync reads current values (**avoids stale closures** — a named root-cause risk).
- `const ledger = useMemo(() => session && dataset ? rebuildReplayLedger(initialCash, actions, dataset, cursor) : null, [session, dataset, actions, initialCash, cursor]);`
- `order(side)`: `ensureSession()` once (creates session + initial cash), then **append the action
  to local `actions` immediately** (ledger updates instantly), toast, and fire a **background**
  `pushSync(action)` that is NOT awaited and does NOT `pause()`/set `busy`. On sync failure, roll the
  action back and toast. `exit()` likewise.
- `seek/selectContract/setSpeed/setTimeframe`: update local state immediately + `scheduleSync()`
  (debounced ~700ms). `togglePlay`: purely local; persist cursor on pause.
- Remove `disabled={busy}` from seek/step/play/buy/sell (keep `busy` only on the one-time
  `ensureSession`). Delete the old blocking `checkpoint`; its role is now `pushSync` (reads refs,
  keeps the server version check; on conflict it re-syncs next change).
- **No look-ahead:** orders use `cursorRef.current` (the current completed bar), never a future bar.
- Financial math unchanged (reuse `rebuildReplayLedger`/`replayStatistics`/`replayUnrealized`).

**Acceptance:** 10 rapid buys are instant, the chart keeps advancing, no freeze; rapid seek is
smooth with no per-seek network; killing the network still lets you trade (a toast notes sync is
pending).

## Phase B — Session persistence (local, survives reload)
Persist a compact record to `localStorage` keyed `algoinsight:replay:v1:<uid>:<datasetId>` with
`{ v:1, actions, cursor, speed, timeframe, contractId, initialCash, sessionId }` on meaningful
transitions (order, pause, seek-commit). On `openDay`, hydrate from it **before** the server resume
resolves; **validate** (schema `v===1`, clamp cursor to the loaded timeline, drop actions whose
index exceeds the timeline). If invalid, discard **only that record** (never wipe other days) and
fall back to the server. Wrap every read/write in try/catch. No credentials stored.

## Phase B — Chart + volume (ReplayChart.tsx)
Audit and fix the lifecycle (these are the brief's chart defects):
- Create the chart **once** (effect keyed on container/dataset identity, not on cursor/trade state);
  never recreate series on ordinary renders or when a trade executes.
- Advance incrementally: on cursor change, use `visibleReplayBars(contract, timestamp, timeframe,
  dataset.intervalSeconds)` and `series.update()` for the newest bar; do a full `setData()` only on
  dataset/timeframe/contract change (then `timeScale().fitContent()` or a deliberate viewport).
- **No look-ahead:** only bars with `time <= timeline[cursor]` are shown; previously revealed bars
  stay visible.
- Volume: histogram on its own scale (`priceScaleId: ''`, `scaleMargins` bottom band), **hide its
  last-value label/price line** so it never prints a stray value on the price axis; align every
  volume bar to its candle timestamp; if the source has no volume, omit it (don't fabricate).
- Validate OHLCV before feeding the series: finite numbers, `high >= max(open,close,low)`,
  `low <= min(...)`, strictly ascending unique timestamps (the engine offsets equal timestamps).
- Resize: a single `ResizeObserver` on the container, cleaned up on unmount; ensure the container
  has non-zero height on Android before creating the chart; re-fit on rotate / bottom-sheet open.

## Phase B — Historical data + trading dates (Dec-2024, 29 Oct)
- Audit the **actual** provider range in `fno-replay` `catalog`/`historical.ts`: oldest/newest
  candle, supported instruments/intervals, pagination/truncation, and whether a requested date
  returns partial data or a cached response for the wrong date. **Report the real range** — do not
  claim Dec-2024 works unless the provider returns it.
- Trading calendar (`_shared/replay/calendar.ts` + `trading_holidays`): distinguish valid session /
  weekend / exchange holiday / **no local data** / **load failed** as separate states. Use
  Asia/Kolkata; don't disable all weekends blindly (allow special sessions); never substitute the
  device's current date. Date picker: show the real available range, a loading state per date, and
  prevent a prior date's candles from showing under a new date (guard with the existing `op`
  token/`token !== op.current` pattern already in `openDay`/`resumeSession`).
- If a date has no data, show a clear actionable message — never fabricate candles/volume or
  substitute live prices.

## Phase D — Android-first UX (don't copy any other app; keep Algo Insight's identity)
Make the chart the priority on small screens: instrument + date + timeframe compact at top; chart +
volume take most of the height; a **compact playback toolbar** (rewind, prev, play/pause, next,
`cursor+1/N`, speed) with accessible labels; buy/sell with a lots stepper inline; a concise position
summary (cash, realized/unrealized, open/closed count) with closed-position details in a bottom
sheet. Eliminate horizontal overflow (the current screen overflows) — audit for fixed widths,
`min-w`, and nested scroll; respect safe-area insets and the bottom nav; this is a Capacitor WebView,
so fix it in the web layer (no new native plugins).

## Phase C — Performance
Keep the dataset immutable; don't copy candle arrays per tick; memoize `timeline`, `ledger`,
`chartFills`; one `ReplayClock` per dataset (already the pattern); pause the clock when the tab is
hidden (already present) and clamp on resume. At 12x/24x, keep engine progression correct even if
you throttle visual chart updates.

## Guardrails (do not violate)
- Replay must never call any live-trading path. Keep live F&O and replay separated.
- No fabricated candles/volume/sessions; model option prices are "model estimates", not exchange
  quotes.
- Don't change the accounting model to "look right" — fix with tests if it's wrong.
- Don't alter unrelated screens.

## Tests (create/update; run `npm test`, `npx tsc -p tsconfig.app.json --noEmit`, lint)
- Cursor: first/last/one-candle/empty/negative/`=== N`/repeated-next/rewind/end-of-session/
  date-change-while-loading/timeframe-change/old-saved-session. (Extend `src/test/replayCursor.test.ts`.)
- Trading: buy creates position; sell reduces/closes per rules; multi-entry average price; partial
  exit realized P&L; unrealized P&L; fees; rapid taps don't double-execute; order doesn't reset the
  cursor or stop playback. (Extend `src/test/fnoReplay.test.ts`.)
- Dates: timezone parsing; weekends/holidays; special sessions not auto-rejected; 29 Oct and
  Dec-2024 checked against the real calendar + provider.
- **Local-first:** mock/forbid network during `order`/`seek`/advance/restore and assert **no**
  `fno-replay` request on the critical path (only the debounced sync fires, after a delay).
- Android: run build + typecheck + tests; if no device is available, say so — don't claim an
  unperformed on-device test passed.

## Final report (required)
Root causes · files changed · how cursor/playback were fixed · verified historical range + provider
limits · chart/volume repair · which ops now run on-device · perf bottlenecks removed · Android UX
changes · exact test commands + results · remaining unverified items. Distinguish
**implemented / tested / unverified**. Don't report success just because code was edited.

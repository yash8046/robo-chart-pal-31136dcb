# F&O replay: real historical data and unified screen

Date: 1 November 2026.

## Data model
- `replay_datasets` rows with `payload.format = 'underlying-v1'` store only the underlying's **completed real intraday candles** for one trading day (`hist-v1-<SYMBOL>-<YYYY-MM-DD>`), plus prior-session inputs known before the open: previous close, India VIX close (indices, × `iv_factor`) or 30-day realized volatility and month-end exchange ticks (stocks). New columns: `underlying`, `interval_seconds`, `bar_count` (migration 0034).
- Source: the app's existing Yahoo chart path (`_shared/market/yahoo.ts`, now with `period1/period2`). 1-minute bars while the session is ≤ 28 days old, 5-minute bars to 57 days. Candles are restamped at completion and restricted to 09:15–15:30 IST. Invalid or missing candles are dropped and listed as missing intervals, never interpolated. A day with < 80% coverage is rejected.
- `_shared/replay/historical.ts` derives contracts at load from the payload and the **live** spec (`fno_instrument_specs` via `loadFnoRuntime`, `instrumentForExpiry` for stock contract months):
  - two monthly futures (cost of carry);
  - CE/PE for the first two option expiries, on strikes covering the day's range ±3 steps (max 24 per expiry);
  - multiplier 1.

  Prices come from the same Black-Scholes code as live practice. `assertReplaySpecs` rejects any contract whose lot, tick, multiplier or strike grid differs from the live spec. The server runs it on every load, and the app runs it again when it rebuilds the dataset from `{ payload, instrument }`.
- Option and futures replay prices are **model prices on real underlying candles**. They are not exchange trade records, and the UI says so. They are never labelled "illustrative".
- Synthetic samples (`sample-v2-<SYMBOL>-<date>`) use the same builder. They are offered only when no real day is stored for that instrument, and are labelled synthetic everywhere.

## Ingestion
- On demand: `dataset` and `start` for an unsaved `hist-v1-…` id fetch and store the day once. This is rate-limited to 8 new days per user per 10 minutes and deduplicated within each function instance. The stored row is re-read so every caller replays the same copy. Provider failure returns `status: 'unavailable'` (HTTP 200), following the outage rule.
- Scheduled: `fno-replay-ingest` (cron-guarded) runs at 16:05 IST on weekdays. It checks the last 3 completed sessions for active index instruments and skips stored days.

## Sessions
- `start` returns the user's existing session for that day (`resumed: true`) rather than inserting another row. `delete` removes one of the user's own sessions.
- The catalog returns sessions deduplicated by id, with date, underlying, total bars and progress %. Sessions on retired v1 samples are marked retired and can only be deleted.

## UX
- `/fno` is the single F&O screen with tabs Option Chain | Futures | Positions | Strategy | Replay.
- On phones replay is the whole screen: timeframes and chart tools, the chart, a row of pills (Play, date, positions with the running result, speed, Go to candle, Sessions, Settings), then the order ticket. Contract, expiry, strike and option chain are in one sheet behind the contract name. Desktop shows the same controls under the chart, with the option chain below.
- Orders: Market fills at the close of the current candle. Limit waits for its price and fills at it, or at the open when a candle starts past it. Stop-loss and target are set in Positions or dragged on the chart. Lines on the chart can be moved and removed.
- Positions has three tabs: open and closed trades, insights, and notes. Notes, waiting orders and levels are stored with the day on the device.
- At the end of a day, Play becomes Next day.
- `/fno/futures` and `/fno/options` redirect into the Replay tab. `/fno/market` redirects to `/fno`. Charts F&O mode mounts the same `ReplayPanel`.
- Chart:
  - fixed bar spacing 7 and right offset 6, framed once per contract/timeframe;
  - opens after 30 warm-up bars;
  - volume is an overlay in the bottom 14% with no last-value label or price line, shown only when real volume exists;
  - IST tick labels; the attribution logo is off.

## Not verified here
The sandbox cannot reach Yahoo or the backend. Before relying on real-day replay in production:
- apply migration 0034;
- deploy `fno-replay` and `fno-replay-ingest`;
- open a recent NIFTY day and confirm one row in `replay_datasets` with about 375 bars;
- check a stock day whose expiry has contract-month metadata.

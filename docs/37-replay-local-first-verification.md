# Replay local-first repair — 1 November 2026

## Implemented

The existing shared engine remains the only financial engine. ReplayPanel now applies orders/position closes against the current completed cursor locally. Seek, contract, timeframe, speed, play and pause no longer wait for a checkpoint. Initial session creation still requires the owned account's server-provided starting cash; subsequent offline actions remain usable.

Canonical local state is actions + initial cash + cursor/settings. Owner/day-scoped v1 localStorage records contain no credentials, validate action history, clamp saved cursors, and remove only an invalid record. Once the immutable dataset loads, local state hydrates before resume resolves. This is not an offline cold-start dataset cache: a fresh reload still needs catalog/dataset access.

Snapshots debounce for 700ms, serialize requests, read current refs and retain transitions during an in-flight request. Acknowledgements update the persistence version, never replace the local playback cursor. Network failures retain local progress; online/next transition retries without a loop. Definitive validation rejection removes new rejected actions where the remaining history is valid. Divergent remote action history blocks writes rather than silently overwriting another window.

The checkpoint accepts a bounded action history, rejects duplicate IDs and out-of-range indices, and recomputes every fill from historical data and server-owned cash before its existing CAS commit. No live-order path, price payload, dependencies, second engine, or native plugins were added.

## Cursor, chart and volume

Existing ReplayClock constructor/seek clamping was retained. Day changes clear the prior dataset and retain operation-token response guards; a stale response cannot show old candles under a new date. One clock exists per dataset. Orders do not pause it.

ReplayChart retains its chart through cursor/trade renders, waits for non-zero dimensions, and uses one cleaned-up ResizeObserver. Forward jumps update the previous aggregate tail plus new bars, rather than resetting the series. Dataset/contract/timeframe changes and backward seeks reset visible data. Indicators and drawings remain on the existing paths. Defensive validation drops malformed OHLCV and duplicate/descending timestamps.

Volume uses a separate bottom-band scale with hidden last-value/price-line labels. Aggregation no longer creates zero volume when input volume is absent. Derived futures/options do not claim the underlying's volume as contract volume. No modeled contract volume is manufactured.

## Historical evidence

Live database read on 1 November 2026 confirmed:

| Underlying | Stored dates | Resolution | Count/range |
|---|---|---|---|
| NIFTY | 28, 29, 30 October 2026 | 1 minute | 375 each; 09:16–15:30 IST completed bars |
| CDSL | 14, 30 October 2026 | 1 minute | 361 / 362; incomplete session intervals reported |

Payload dates matched row dates. The oldest stored real underlying day is 14 October 2026 and newest 30 October 2026. This is actual saved coverage, not a claim that every intervening date/instrument exists.

The existing Yahoo path requests a specific session range; it has no pagination. Normalization filters to the requested IST date, deduplicates timestamps, reports missing intervals and rejects coverage below 80%. Code permits 1m through age 28 days and 5m through age 57 days; candidate dates are eligibility, not verified provider delivery. Stored days survive this age cutoff and plan date caps still apply. October 29 NIFTY is verified stored. December 2024 is outside on-demand retention and no December 2024 dataset exists: unsupported, not repaired by inventing candles or extending a date picker.

Calendar states distinguish saved session, weekend, holiday, no local data and load failure. A verified stored weekend/holiday session remains selectable (special-session exception). New unusual-hour special sessions still require a validated historical source/session-hours configuration; this work does not fabricate one.

## Android web-layer changes

Replay workspace is constrained to the viewport, instrument/date controls wrap, timeframe/tool rows scroll internally, buttons retain 44px targets, chart height increases to 48dvh on phones, and position rows wrap. Closed trades remain in the existing bottom sheet. Scoped theme/safe-area/native blur rules remain intact.

## Validation and limitations

Results are recorded after commands and authenticated browser checks; see the final report for final counts. No physical Android device was available. Existing accounting intentionally supports independent full-lot entries and full-position closes; Buy/Sell indicate position direction, not netting. Multi-entry averaging and partial exits are not added because that would change the accounting model. Paid 12x progression is engine-tested; 24x is not enabled by existing entitlements.

### Commands/results

- `npm test -- src/test/replayLocal.test.ts src/test/replayCursor.test.ts src/test/fnoReplay.test.ts src/test/fnoReplayHistorical.test.ts`: 48 passed across four files.
- `npm test`: 339 passed, 1 failed (existing chartTypes assertion excludes the already-present Range type). Run preceded the last additional cursor test.
- `npm run lint`: 1,324 errors / 127 warnings repository-wide. Targeted `bunx eslint` for all changed replay TS/TSX files: zero errors, five warnings (ref cleanup/dependency/fast refresh).
- Harness build/typecheck: latest entries report `build OK`. Manual `tsc`/build were not run because project checks run automatically.
- `fno-replay` deployed; authenticated browser and database readback confirmed action snapshots persisted (21 actions, 15 open positions, 3 closed trades at verification).

Authenticated 394×852 browser test forbade `fno-replay` requests: ten option buys changed open positions from 6 to 16 immediately, playback remained active, and no immediate replay request occurred. Only the delayed checkpoint attempted network. Closing a position worked offline; reconnect persisted the action history; reload read back 15 open / 3 closed. Phone, 852×394 rotation, and 1280×1800 desktop had zero horizontal overflow and no page errors. Chart canvas was nonblank and sized 394×356 CSS pixels. Engine tests also cover rapid seeks and the 12x cap.

Unverified: physical Android rendering/performance, paid-account 12x UI, new provider retrieval beyond stored evidence, unusual-hour special-session ingestion, and multi-window conflict UI end-to-end. Partial exits/averaging remain unsupported by the unchanged engine. Fully offline cold-start reload is not supported because only compact state, not candle datasets, is persisted locally.
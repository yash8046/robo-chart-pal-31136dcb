# Android F&O / Tools refinement and device-only replay

## Delivered
- Compact six-tab F&O navigation, readable quote strip, touch-safe selectors, restrained glass surfaces and reduced-motion-aware transitions. Native glass stays blur-free.
- Reference arrangement for replay playback and Buy / quantity / Sell controls; units prominent, lots editable, positions sheet with realized P&L, wins/losses, holding time and entry/exit details.
- Compact Tools hub and shared market controls; tightened journal, breadth and margin layouts without changing calculations or permissions.
- Replay uses the existing pure engine. No `start`, `checkpoint` or `delete` replay writes occur during normal use. History, account starting cash and plan verification remain online. Existing owned cloud sessions import read-only; local owner/day state takes priority.
- Immediate local action persistence, five-second progress checkpoints, pause/background saves and session discovery. Offline shield bypass applies only to initialized mounted replay.
- Persistent chart canvas, resize without refitting zoom, clamped cursor and genuine prior-session context for the same contract when a stored preceding day is available. No fabricated candles or contract volume.
- Calendar can navigate to 2024 and attempt eligible paid dates beyond provider retention. Free newest-date caps remain unchanged. Missing archives return typed unavailable, not replacement candles.

## Files
ReplayPanel, ReplayChart, ReplayPositions, replay.css; replay local/repository/offline helpers; FnoMarketPage, OptionChainTable, OptionStrategyBuilder, FnoTradeSheet, FnoPositions; ToolsPage, ToolLayout, MarketSwitch, tools.css, JournalPage, BreadthPage, MarginPage; NoInternetOverlay and AlgoBotBubble; shared replay calendar, fno-replay; replayDevice tests and architecture notes.

## Verification
- 105 tests passed across nine replay, options, orders, stock-tier and Tools suites.
- Authenticated browser, real NIFTY 30 October 2026: ten affordable option buys plus a close executed offline; playback continued; eleven actions persisted and survived reload; no replay write requests; no page errors.
- Six F&O tabs and Tools inspected at 394×852, 852×394 and 1280×1800 in both themes. No horizontal page overflow. Loaded portrait/desktop candles render; landscape uses scrolling to reach chart and controls.
- Historical read: 29 October 2026 returned 375 genuine underlying candles. 2 December 2024 returned HTTP-success typed unavailable with no bars. Calendar exposes 2024–2026, and 29 October is enabled.
- Automatic application checks report build OK.

## Limitations
- No physical Android device validation. Live order execution/filled-state rows were not re-exercised during closed market hours; server accounting paths were retained and regression-tested.
- December 2024 requires a genuine archive or imported dataset; none was supplied. Fully offline cold-start history loading is not implemented; a loaded session can trade offline.
- Replay progress no longer synchronizes between devices. Clearing app/browser data removes device-only progress. Cloud histories remain untouched.
- Prior-session context is optional, loaded only from an existing eligible stored day for the matching contract. Real derived contract volume remains absent unless supplied by genuine contract data.
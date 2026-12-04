# Roadmap

## Restore market tabs and refresh all admin pages
- [x] Restore the previous pill tabs on Stocks, Crypto and F&O without removing stars or changing views; Watchlist selection verified on all three
- [x] Apply a shared glass admin shell, navigation, cards, forms and safe mobile layouts to every admin route
- [x] Verify 23 signed-in admin routes at 320px in both themes and desktop; no horizontal page overflow or runtime errors; menu search and live user-detail drawer verified; 8 watchlist regressions pass
- Verification isolated the unrelated compulsory daily-reward overlay with browser-only CSS (no claim or account writes); admin settings mutations and installed-device behavior were not tested.

## Market Watchlist and Positions polish
- [x] Simplify F&O saved-contract rows and position cards without changing trading
- [x] Share minimal professional tabs across F&O, Stocks and Crypto
- [x] Add functional stock/crypto watchlist stars and verify signed-in mobile/desktop flows; 16 focused tests pass
- Existing broader F&O order/options tests have five margin/config expectation failures; no trading engine changes in this UI task.

## F&O contract quick actions and discovery
- [x] Preserve and restyle draggable contract quick-action sheet across Explore, Watchlist, chain and futures
- [x] Keep watchlist, notes, chart, option-chain and server-priced Buy/Sell actions working
- [x] Add separate Top Gainers, Top Losers and MCX Commodities cards using real available data only
- [x] Run focused tests and verify mobile/desktop interactions

## iOS onboarding privacy
- [x] Remove iOS personal-information prompts; use Apple-provided name locally
- [x] Keep iOS appearance/region/avatar preferences local; disable optional analytics collection and ATT prompt
- [x] Preserve authenticated server trading/billing safeguards; 44 tests and signed-in minimal setup/readback verified
- [x] Document unavoidable server-owned functional records and physical iOS validation limits in docs/40-ios-privacy.md
- [ ] Installed iOS Apple sign-in, push, ads and purchase regression — requires Xcode/iPhone, unavailable in sandbox

## F&O chart / chain price discrepancy
- [x] Audit contract, expiry, timestamp and pricing provenance across charts and chain
- [x] Align quote pricing instant, replay effective ticks/listed strikes and chart opening timestamps without changing accounting
- [x] 97 regressions passed; signed-in NIFTY 3 Nov real underlying history (375 bars), chain/chart ₹314.40 match, futures/source labels verified; exchange derivative data remains unavailable

## Android F&O / Tools and device-only replay
- [x] Compact all six F&O tabs, reference trading strip/positions sheet, Tools controls and transitions
- [x] Device-only replay execution/persistence, safe owned cloud imports, truthful candles/volume and stored prior-day context
- [x] Older-date selection with holiday/plan gates; 29 Oct 375 bars verified; Dec 2024 explicitly unavailable
- [x] 105 regression tests; authenticated offline ten-order/close/reload flow with zero replay uploads; six-tab/Tools both-theme viewport checks; docs/38 report

## Replay session conflict repair
- [x] Prevent checkpoints before the resumed cloud version is known
- [x] Recover compatible stale saves once; retain divergent device progress without runtime errors
- [x] 55 regression tests passed; signed-in save/reload and forced stale-version recovery verified with HTTP 200, no page errors

## Replay local-first repair
- [x] Local execution, debounced version-checked sync, and owner/day-scoped reload recovery
- [x] Persistent chart, incremental candles, truthful volume and responsive replay controls
- [x] Historical date/provider evidence and calendar states — NIFTY 29 Oct verified; Dec 2024 not available
- [x] Replay regression tests, authenticated ten-order offline/playback/close/reload flow, phone/landscape/desktop checks, and evidence report
- Physical Android validation unavailable; full repository lint and the unrelated existing Range chart-type test remain failing outside this replay scope.

## F&O build pack (phases 01–04) — done
- [x] 01 GTT: gtt_orders migration + flags + wake-on-demand cron, `gtt` API, `gtt-eval` evaluator, trade ticket GTT + OCO, Orders GTT section — API verified live (create/list/modify/cancel, OCO)
- [x] 02 AMO: fno_orders AMO columns + flags, place_limit amo parking, modify_amo, `amo-release` cron — verified live (park → modify → cancel, funds released)
- [x] 03 Chart replay: setup flow + plan caps + real dataset pipeline already existed; repaired skipped 0034 migration (columns + daily ingest cron); added on-chart entry/exit markers with P&L badges
- [x] 04 Live fill: executions + processed_executions + Realtime publication + idempotent recording in fno_commit_order_account + useFnoRealtime client hook

## Open (blocked on timing/environment, not code)
- Live GTT trigger during market hours (evaluator skips when closed) — verify next session
- AMO release at 09:12 IST next trading day — verify next session
- Realtime fill delivery on installed Android device

## Notifications, onboarding reset, paid-only achievement sync
- [x] Set onboarding to not completed for svskdmw476@privaterelay.appleid.com
- [x] Remove notifications not shown in Settings (crypto movers 08:40/12:40/16:40/20:40, top gainers digest, closed-market crypto substitutes, 3 AM milestones)
- [x] Portfolio movers: paid plans only, at most once per hour, market hours only
- [x] Lean default schedule for all users (region-based markets, ~3–5/day) and Settings copy that matches dispatch
- [x] Clear the 40k-row notification inbox history
- [x] Achievements: paid users sync to server; free users keep them on device; upgrade syncs device achievements

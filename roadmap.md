# Roadmap

## AI news shutdown and model investigation (2026-11-01)
- [x] Pause news-ingest/news-cleanup schedules, disable news_config ingest, delete deployed news-ingest; both endpoints verified 404; unrelated notifications unchanged
- [x] Trace Flash Preview requests to separate news_config ingest.model, not an automatic provider fallback; corrected to Gemini 3.1 Flash Lite; all nine saved MODEL_ settings and checked user-feature usage already match
- [x] Seven regression tests pass, including live disabled schedules/config and exact model; both direct news calls return 404

## F&O replay: real history and unified screen (2026-11-01)
- [x] Replay contract lot/strike/tick come from fno_instrument_specs (incl. stock contract months) and are re-validated on dataset load (server and app)
- [x] Real past sessions: completed 1m (≤28 days) / 5m (≤57 days) underlying candles ingested on demand and by a daily index job into replay_datasets; derivative bars from the shared Black-Scholes model; synthetic sample only as labelled fallback
- [x] Chart: volume never labels the price axis, candles kept above the volume band, warm-up bars + fixed spacing (no single stretched candle), IST time axis, attribution logo off
- [x] Start resumes the user's saved session for that day; saved sessions list deduped by id, labelled date · contract · progress, with delete
- [x] Replay is a tab of /fno (Option Chain | Futures | Positions | Strategy | Replay) using the shared OptionChainTable; Buy/Sell with lots fills at the cursor bar; old /fno/futures, /fno/options, /fno/market links redirect; Charts F&O mode mounts the same panel
- [x] Mobile nav: 5 items (Charts grouped under Tools); no tab highlighted on pages no tab owns
- [x] 13 new tests + existing replay/options/tools suites pass; browser check (mocked backend) at 393px light/dark: no overflow, no page errors
- [ ] Apply migration 0034 and deploy fno-replay + fno-replay-ingest; verify a real ingested day against live Yahoo data (blocked from this sandbox)

## Additive Tools hub, journal, margin and breadth (2026-11-01)
- [x] Audit existing backtests, trade records, pricing/accounting, permissions and market caches; approved additive plan
- [x] Tools hub and old-path redirect; three-market custom/template-only backtests reuse existing engine (F&O underlying history explicitly labelled)
- [x] Owned closed-trade/day journal, 20-tag cap, bounded notes/private screenshots, inbox, metrics/curve/calendar/breakdowns, Pro credit-gated observational AI and shared capped XP
- [x] Server-clamped margin settings, snapshot-based cash/loan/funding accounting and admin audit; rollback-only deployed equity/crypto/limit/bracket invariants pass; custom_margin_enabled remains OFF
- [x] Shared-cache three-market breadth; signed-in actual coverage/timestamps/degraded states verified, no missing-as-unchanged
- [x] 61 targeted tests and clean build; functions deployed; signed-in journal readback, template run, selectors, breadth, legacy redirect, Free margin gate, admin audit and phone hub verified; docs/35-tools-hub.md
- [ ] Paid-account AI review and margin save/reset/order UX; requires a paid-account test session. Custom margin stays disabled until verification; native device checks remain unavailable.

## Stock F&O and plan refresh tiers (2026-11-01)
- [x] Added 218 source-backed stock rows with expiry-month lots/steps and grouped searchable selection; admin-editable, due for review
- [x] Shared stock historical volatility/month-end ticks, six-hour history cache, configurable Free/paid/degraded cadence and server-enforced Free date access; deployed
- [x] 71 targeted tests pass, build OK; signed-in SBIN/RELIANCE chains, HDFCBANK January 750-unit ticket, queued DAY limit lock/cancel/refund, strategy, phone overflow and saved replay resume verified; docs/34-stock-fno-tiers.md
- [ ] Stock market fill / closed-app bracket exit / device push — waits on open market and installed device; existing market-hours blockers below retained

## Additive chart types (2026-11-01)
- [x] Add Columns and configurable Kagi with shared price scale, menu and persisted selection
- [x] 24 chart/replay tests pass; signed-in Columns/Kagi render with SMA and horizontal drawing, selection survives reload, 394px menu fits; zero browser errors and build OK; F&O/replay engine and layouts untouched

## Closed-app F&O order fills (2026-11-01)
- [x] Add guarded market-hours-only, wake-on-orders scheduled checker; shared server pricing and atomic account commits; deployed
- [x] Durable deduplicated fill notifications and open-app reconciliation; settlement schedules unchanged
- [x] 43 tests pass; live DB CAS/outbox/lease and wake/drain assertions pass, temporary rows removed; deployed job rejects signed-in caller and skips closed market; signed-in F&O account reads, build OK
- [ ] Observe real closed-app limit fill, bracket exit and device notification — blocked until market hours (Mon 2 Nov, 09:15 IST); no clock/price bypass

## F&O remaining phases (2026-11-01)
- [x] Admin controls: F&O on/off, trading kill switch, AI switch, chain refresh seconds, margin %; DB lot sizes/strike steps (Jan-2026 values flagged for review) and holiday calendar with admin editors; signed-in admin page renders
- [x] Limit and bracket orders (DAY/IOC), locked funds, server-priced fills, open-orders list with cancel and SL/target edits, watcher + toasts/push; signed-in queued DAY limit locked and cancel released funds
- [x] AI Insight on chain and strategies (bias + observations only) and "describe a view" starter legs, credit-gated; signed-in chain insight returned NEUTRAL bias with observations
- [x] Credits popups and F&O XP/achievements through the existing systems
- [x] Scheduled server-side expiry settlement (idempotent, holiday-aware, notifies users); test account settled once, re-run changed nothing
- [ ] Live fill of a limit/bracket and trade-sheet market order — waits for market hours (Mon 2 Nov, 9:15 AM IST)

## Provider-independent F&O ingestion (2026-10-31)
- [x] Audit existing infrastructure and verify NSE interface/access evidence; unapproved public scraper disabled
- [x] Implement validated normalization, permission-gated adapter, shared snapshot storage and lease protection; service-only grants verified
- [x] Integrate authenticated discovery/chain/futures/status API and existing F&O UI; deploy fno-live
- [x] 44 tests pass; signed-in NIFTY/HDFCBANK unavailable flow, API validation and phone/desktop overflow checked; build OK; costs/deployment in docs/31-fno-ingestion.md
- [ ] Activate real ingestion — requires an authorized provider and confirmed access/storage/redistribution rights

## Chart logo and live F&O request (2026-10-31)
- [x] Resolve provider-outage 503 handling: typed unavailable state, retry cooldown, no fake quotes; 17 tests pass; signed-in deployed Options returns HTTP 200 unavailable, zero page errors, Replay opens, build OK
- [x] Diagnose deployed scraper failures: upstream fetch raises TypeError; added safe source diagnostics; ordinary NIFTY/BANKNIFTY options and two alternate public requests timed out; 15 tests and signed-in unavailable-state checks pass
- [x] Add separate authenticated live-contract workspace, ordinary public NSE requests, bounded caching, manual refresh and explicit unavailable state; 15 tests pass and signed-in Futures/Options requests verified without overflow or page errors
- [x] Remove the added Algo Insight logo from the chart without removing the brand elsewhere
- [x] Check live NSE F&O sources and free wrappers against official terms; no verified zero-cost commercial redistribution grant found; logo removal verified in signed-in Charts and build OK
- [ ] Verify live F&O contract delivery — blocked: deployed NIFTY/BANKNIFTY public-source requests return no usable contract data; no fabricated fallback or restriction bypass; historical replay remains isolated

## F&O data and Android refinement (2026-10-31)
- [ ] Connect real historical contract data — blocked: no source with verified public commercial replay permission and required intraday metadata; no paid purchase authorized
- [x] Investigate requested free-library scraping: nselib, nsepython, jugaad-data and public datasets do not establish both reuse rights and required contract-level intraday coverage
- [x] Refine scoped glass surfaces, collapsible selectors, bottom chart tools, lots stepper and unobstructed Android-safe positions sheet using supplied references
- [x] Charts picker opens the same replay workspace; F&O follows Crypto on phone and desktop navigation
- [x] 22 tests pass; signed-in buy/close/save/resume reads back a completed trade; Charts picker works; 393px and 1280px light/dark checks show no horizontal overflow or page errors
- [ ] Physical Android verification — requires rebuilt installed app and device; browser checks do not establish native performance

## Futures & Options replay (2026-10-31)
- [x] Audit current routing, chart tools, trading, plan validation, storage and historical data coverage
- [x] Add integrated F&O navigation, Futures/Options workspaces and reusable historical chart/tools
- [x] Build deterministic cached replay, isolated server-priced trading, owned session persistence and backend plan limits
- [x] 22 targeted tests pass; signed-in Futures buy/close and Options sell/close, playback and saved-session readback verified; 390px layout has no horizontal overflow; zero browser errors; RLS/grants and profile identity checked
- [ ] Activate validated production contract datasets — blocked on permitted historical futures/options data; no suitable existing provider or supplied dataset identified

## Gemini 3.1 Flash Lite everywhere (2026-10-31)
- [x] Align every AI feature, nine saved model settings and the admin model list with Gemini 3.1 Flash Lite only; deploy all generation functions and reject stale MODEL_ overrides
- [x] Authenticated catalogue confirms supported/non-deprecated model; 14 tests pass, build OK; signed-in admin shows nine matching entries and one model option; Algo Bot returns HTTP 200 and ai_usage confirms success on google/gemini-3.1-flash-lite

## Missing Elite upgrade in admin (2026-10-28)
- [x] Trace the 18 October Elite payment: Google-confirmed ₹499 renewal was hidden under the 18 September purchase date
- [x] Record confirmed renewals separately with duplicate guards; 4 tests pass; signed-in admin shows ₹598 for last 30 days and the 18/10/2026 Elite row

## Banner loading regression (2026-10-28)
- [x] Reproduce and repair stale onboarding eligibility and failed native attachment handling without speculative retries; live adsEnabled=true and all ad kill switches=false
- [x] 17 banner/ad-economy tests passed; preview build OK; failures now report load, layout or attachment reason instead of disappearing silently
- [ ] Confirm actual installed-app banner delivery — requires updated native app and device logs

## Adaptive market banners (2026-10-27)
- [x] Confirm Android/iOS already use SDK adaptive sizing and retain existing Stocks/Crypto Watchlist Gainers and Crypto Top Losers banners
- [x] Add the missing Stocks Top Losers banner for enabled markets with available losers
- [x] 19 tests pass, including adaptive width/height propagation, token isolation, banner lifecycle and request economy; preview build OK
- [x] Signed-in app DOM confirms two stock loser lists and crypto loser/gainer lists without page errors; Daily Rewards overlay blocks visual inspection, and this account has no stock gainers at check time
- [ ] Installed-app banner delivery — requires a rebuilt store app and physical device

## Ad requests and notification spacing (2026-10-27)
- [x] Remove boot/native-card and fullscreen refill preloads; deduplicate preparations; retain banner and opt-in reward rules
- [x] Deploy 12:20 PM IST stock-midday rules; reschedule live stock digests to 12:35/21:35 and crypto movers to 08:40/12:40/16:40/20:40 without increasing cadence
- [x] 18 targeted tests passed; live schedules read back; ordinary-user scheduled-function call denied as expected
- [ ] Installed-app ad request/device validation — requires a rebuilt native release and device; native compilation tools unavailable here
- [ ] Observe next real midday/evening deliveries — requires those future dispatch windows; exact device arrival cannot be guaranteed

## Comprehensive AdSense content audit (2026-10-27)
- [x] Read-only source, database and deployed/rendered URL inventory; 20 URLs classified before page edits
- [x] Repair confirmed website navigation, Learn, transparency and schema defects; preserve retired URLs/native exclusion
- [x] Verify eight core pages plus two retired samples, both themes at 390/1280, lesson anchors and app entry; 13 tests pass; final audit in docs/27-adsense-content-audit.md; no deployment/submission
- [ ] Ad consent enforcement/CMP — requires a focused legal and provider configuration decision; notice alone does not gate ads
- [ ] Initial-HTML content and true removed-page HTTP status — require approved rendering/hosting work, not restored bulk pages
- [ ] Owner/legal details, provider rights and contact delivery — require owner confirmation; Apple listing remains HTTP 404

## Floating-glass website refinement (2026-10-27)
- [x] Refine floating header and balanced wide-screen hero without changing app behavior or SEO
- [x] Replace homemade store buttons with official, unmodified badge artwork
- [x] Verify 375/768/1024/1440/1920/2560 in both themes, navigation, keyboard access and hosted badge delivery; seven tests pass
- [ ] Apple destination availability — supplied URL still returns 404; requires a working published listing (also tracked below)

## Public website refinement (2026-10-27)
- [x] Refine existing header, hero, buttons and illustrative previews with website-scoped theme tokens
- [x] Centralize existing Play and supplied Apple links; add accessible downloads
- [x] Verify six widths in both themes, navigation, no CTA glow and preserved eight SEO routes/app entry; seven tests pass
- [ ] Working Apple download destination — supplied App Store URL returns HTTP 404; needs confirmed published listing

## Writing quality (2026-10-27)
- [x] Audit generation prompts, providers, live schema/settings, storage, rendering and citation/export paths
- [x] Integrate shared evidence-first/editorial instructions in seven functions without model/request changes or extra routine calls; deploy functions
- [x] Evidence safeguards and parser tests; seven simplified live samples and authenticated Algo Bot UI check; limitations in docs/24-writing-quality.md

## Stock detail live candles (2026-10-25)
- [x] Confirm and fix closed-session phantom bars, exchange-open alignment and accumulated OHLC; 33 targeted tests pass, preview build clean
- [x] Browser: RELIANCE stock detail renders the last session on Sunday without a current-date bar or runtime errors
- [ ] Real market-hours native rollover check — waits on updated installed app/device and live trading session

## Detail timeframes and Portfolio banner (2026-10-20)
- [x] Diagnose substituted resolutions, per-tick crypto canvas recreation, stale response races and fixed daily percentage
- [x] Implement real interval aggregation, selected-candle/period change, metadata reuse and Portfolio content gutters
- [x] 131 tests pass; real BNB/RELIANCE 1m–12h browser checks retain canvas, zero repeated stock metadata reads; docs/22-detail-timeframes.md
- [ ] Native Portfolio banner alignment/load/scroll and chart device checks — waits on rebuilt Android/iOS app and physical device

## Explore watchlist movers (2026-10-20)
- [x] Trace zero-price membership and Watchlist-only quote hydration
- [x] Move existing hydration to Stocks outside tab branches; retain cache/sanity guards and shared subscriptions
- [x] 112 tests pass; signed-in first Explore opening contains both real watchlist mover sections without visiting Watchlist, with no browser errors (existing Daily Rewards modal obscures screenshot)

## Resume and guest detail performance (2026-10-20)
- [x] Reproduce repeated signed-in event removing the existing route; measure guest/signed-in first and repeated detail visits
- [x] Preserve same-account UI during revalidation; deduplicate public history and reuse fresh detail caches without changing permissions
- [x] 109 tests pass; real guest/signed-in browser request comparisons and same-DOM resume verified; report docs/21-resume-detail-performance.md
- [ ] Physical Android lifecycle/expired-session and unobscured signed-in interaction — waits on updated installed build/device; existing unclaimed reward popup blocks signed-in visual interaction

## Three-metric R8 audit (2026-10-20)
- [x] Reproduce current release baseline; DEX −5,912 bytes (0.059578%); report conservative/fixed-cohort app-private renaming, no invented total shrinking denominator
- [x] Narrow only audited private app plugin internals; preserve 28 plugins, 428 required methods, 132 fields, 248 annotation-name sets and 18 registry classes in release DEX
- [x] Two comparable unsigned releases, identical compiled inputs/dependencies, 100 Vitest + 2 Python tests; reports/logs in evidence archive and docs/20-r8-three-metric-audit.md
- [ ] Signed minified-device checks — waits on: upload keystore, authorized device and store test setup

## DEX-only measured optimization (2026-10-20)
- [x] Inspect actual release artifacts, effective R8 rules and native reachability; reproduce the reported baseline SHA/DEX metrics
- [x] Retain optimization-only plugin permissions: 812 fewer DEX bytes, 22 fewer method IDs; unchanged dependencies/resources/source behavior
- [x] Two unsigned release builds, Android dexdump/checksum/bridge checks and 99 tests passed; evidence in docs/19-android-dex-optimization.md
- [ ] Signed minified-device integration checks (auth, billing, every ad format, notifications, bridge, core practice flows) — waits on: upload keystore and authorized Android device/store test setup

## Apple Sign-In AGP 9 ProGuard repair + full audit (2026-10-20)
- [x] Audit all 30 Gradle files in project + node_modules; only Apple Sign-In 7.1.0 (latest release) still used proguard-android.txt
- [x] Guarded, version-pinned install/sync patch + regression test that scans every installed plugin
- [x] Real `./gradlew clean :app:bundleRelease` on Gradle 9.1.0 / AGP 9.0.0 / JDK 21: BUILD SUCCESSFUL, R8 ran (unsigned, sandbox)
- [ ] Signed release build + device tests (Apple/Google sign-in, ads, billing, push) — waits on: upload keystore and a phone

## AdMob AGP 9 ProGuard repair (2026-10-20)
- [x] Replace AdMob's unsupported default ProGuard file through a guarded, idempotent install/sync patch; preserve SDK code and keep rules
- [x] Verify fresh-install replay in an isolated dependency fixture, repeat execution, unexpected-input rejection and Android packaging regressions: 12 tests passed; actual release blocked by missing Java
- [ ] Compile release and test all ad formats/consent — waits on: JDK 21, Android SDK and release device

## Approved AGP 9.0 upgrade (2026-10-20)
- [x] Upgrade AGP to 9.0.0 and checksum-pinned Gradle 9.1.0 wrapper with transitional Capacitor/Kotlin compatibility settings; preserve signing, keep rules and CAP_BUILD workflow
- [x] Eight configuration/native-packaging tests passed; wrapper launch fails because Java is unavailable; exact limits documented in android/OPTIMIZATION.md
- [ ] Build release AAB and run device regressions — waits on: Android SDK/JDK and release test device

## Targeted Android resource shrinking (2026-10-20)
- [x] Inspect AGP, release settings and build-tool availability; enable the documented AGP 8.13 optimized resource shrinking opt-in without changing signing or keep rules
- [x] Assess AGP 9.0 against installed Android plugins; retain 8.13 because AdMob's explicit Kotlin plugin requires migration and no Android build environment is available; evidence in android/OPTIMIZATION.md
- [ ] Verify clean release AAB, retained resources, DEX sizes and device regressions — waits on: Java, Android SDK and baseline/replacement release artifacts (wrapper now restored)

## Android install size (2026-10-18)
- [x] Measure checked-in native web payload: one HTML page, ~5.8 MB uncompressed; reported Play size increase cannot be attributed without both release bundles
- [x] Exclude web-only SEO shell from native JavaScript and force a clean native build before Android sync
- [x] Four packaging regression tests passed; preview compilation clean; app and public stock page rendered without page errors
- [ ] Confirm previous-size target in Play Console — waits on: previous/current release AABs and Android build tooling

## Banners and themed cold start (2026-10-14)
- [x] Add Portfolio and Custom Backtest banner placements
- [x] Start eligible banners at mount once width is measurable; remove redundant Android dispatch; 11 regression tests passed
- [x] Restore original cold-start logo with theme-resolved native resources; launch XML verified; signed-in Portfolio and Custom Backtest checked in browser
- [ ] Android ad timing and light/dark cold-launch device checks — waits on: fresh native build and physical device/emulator unavailable in sandbox

- [x] Gate scheduler-only functions (cron secret), verify real cron run
- [x] Lock email-queue functions; retire legacy double-charge buy overload
- [ ] Server trade path: server prices + atomic cash/position RPCs (stocks, crypto, SIP sell, bracket, limit fill)
- [ ] Switch app to server trade path; test
- [ ] Block direct client writes to balance/positions/trades; non-negative available-cash invariant
- [x] Negative-cash accounts corrected to 0 (forensic audit F-02, 2026-10-12)
- [x] Credit history: daily/monthly refills now write idempotent credit_ledger entries (F-04)
- [x] Rate limiter fail-open fixed with bounded in-memory fallback (F-09)
- [x] Dead retry-push cron job removed (F-10); SIP execution email key now per-execution (F-11)
- [ ] Resend delivery webhook (F-12) — waits on: signing secret from Resend dashboard

## Trade engine status
- [x] Server trade path built and tested (rejections, tiny real buy/sell, double-click, parallel sells, order reserve/cancel)
- [x] Web app switched to server path (stocks, crypto, crypto orders, SIP sell, cash reward, starting balance)
- [ ] Block direct balance/holding edits — ready in docs/pending-lock-direct-trade-writes.sql; waits on: build 57 (v5.7) live in stores + minimum_supported_build set to 57
- [ ] Repair two negative-cash accounts — waits on: user's choice

## Engineering handbook (docs/)
- [x] Batch 1: 00, 01, 02 (+ inventory/files.csv), 17
- [x] Batch 2: 03, 04, 05
- [x] Batch 3: 06–10
- [x] Batch 4: 12–16 written (11 still KI-10 section only — full security audit in Batch 5)
- [x] Batch 5: verification + coverage report (docs/18)
- [x] KI-13 fixed (migration 0009), tested anon/forged/admin
- [x] KI-14 fixes applied (migration 0010) and tested
- [ ] KI-14 follow-ups — waits on: next real Play purchase/reconcile, next daily cron runs, a second (non-admin) test account

## iOS payments + Xcode Cloud (Oct 17)
- [x] Xcode Cloud build fix: package-lock.json re-synced with package.json; setup script falls back to npm install if npm ci fails
- [x] Apple keys accepted (Sandbox + App Store Connect OK); Production 401 now falls through to Sandbox
- [x] Apple JWS parser bug fixed ("unexpected unused bits"); 5 stuck Sandbox transactions verify with Apple; grant + duplicate dry-run OK
- [ ] Real iPhone purchase/recovery confirmation (needs device)
- [ ] Confirm credits land — waits on: buyer opening the iPhone app or a new test purchase

## SEO content cleanup (2026-10-18)
- [x] Retired 1,005 bulk-generated SEO pages (473 sitemap URLs + 540 sub-analysis); sitemap now 8 core URLs
- [x] Removed prerender pipeline (postbuild hook, scripts/prerender-seo.ts, entry-seo-ssr.tsx); native CAP_BUILD=1 flow intact
- [x] Retired URLs render a noindex "page removed" screen (hosting cannot return real 410/404 — static SPA fallback only)
- [x] Learn now includes sourced indicator, cost and backtest lessons on its existing URL; no standalone/bulk articles added
- [ ] Manual: resubmit sitemap in Google Search Console, inspect representative retired URLs, then reapply for AdSense

## F&O option chain + practice trading (spec FNO_LOVABLE_PROMPT.md, 2026-11-01)
- [x] Phase 1: Black-Scholes pricing/greeks/IV + instrument config + expiry/strike provider + tests
- [x] Phase 2: /fno/market chain (CE/PE ladder, ATM/ITM, expiries, polling), futures panel
- [x] Phase 3: server-priced practice trading (fno-paper function, isolated F&O virtual account), trade sheet, positions/MTM, square-off, history
- [x] Phase 5: options strategy builder (templates, legs, payoff, metrics, add to positions)
- [ ] Phase 4: limit/bracket F&O orders
- [ ] Phase 6: AI chain insight, credits/XP, scheduled expiry settlement (lazy settlement on account load done), remote flags, DB-driven lot sizes
- [ ] Live in-session order fill check — waits on: market hours (built and unit-tested; server correctly refused orders while closed)

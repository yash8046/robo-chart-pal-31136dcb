# Resume and detail performance — 20 October 2026

## Baseline findings (captured before edits)

### Signed-in resume screen replacement

`AuthContext.tsx` treated every `SIGNED_IN` event as a fresh login. The auth SDK
can emit this event for an existing session on foreground/focus. It set global
`loading=true`, waited for ban/account reconciliation, then cleared loading.
`ProtectedRoute.tsx` replaced its children with AppSkeleton while loading: this
**unmounted the detail screen**, losing local tabs/scroll/chart state.

Actual signed-in browser reproduction: loaded Reliance overview; injected the SDK's
same-user SIGNED_IN notification with an existing real session, delayed the ban RPC
by two seconds. At 300ms there was no h1 and the original title element was absent;
after six seconds the title returned as a **different DOM element**. Hash was retained
but component state was not. This proves the React failure mechanism, not the precise
Android event sequence: a physical WebView lifecycle trace is still required.

Existing App appStateChange/push/currency and visibility listeners do not set auth
loading; their cleanup paths exist. No additional native listeners were introduced.
No failed market request intentionally removes the authenticated application shell.

### Detail fetching

The browser did **not** reproduce a general guest-only speed penalty. In equivalent
first-open sessions, signed-in stock cold entry was slower due to auth/account setup.
Both modes share the same public market fetch path and keys; private reads stay gated.
Verified avoidable costs affecting guests and signed-in users alike:

- Stock revisits already paint the module-cached snapshot, but immediately repeat the
  stock metadata DB read and background fundamentals function even while data is fresh.
- Crypto requests weekly raw candles again when USD/INR changes, although high/low
  computation uses raw values and does not depend on the exchange rate. Both modes
  produced duplicate identical `BTCUSDT:1w:52` requests on first open.
- Every crypto revisit repeats three history requests (1m chart, 5m AI context,
  weekly range). fetchKlines had neither in-flight sharing nor freshness caching.
- Yahoo history had completed-result caching but no in-flight request sharing.

Requests are already largely concurrent: stock metadata and FX run together; history
starts after the correct directory symbol is resolved. Fundamentals enrich afterward.
Crypto weekly/1m/5m requests start together. No unsafe speculative symbol request or
new public endpoint was added. Nonessential fundamentals do not block first render.

## Targeted changes

| File | Reason |
|---|---|
| src/contexts/AuthContext.tsx | Already-ready same-user SIGNED_IN updates session without boot loading/remounting; ban recheck remains asynchronous; stale startup/deferred callbacks cannot resurrect an older session; hydration rejection settles loading; unsubscribe/disposal retained |
| src/lib/binanceApi.ts | Public history requests share an in-flight promise, then bounded 24-entry cache; 15s chart history and 60s weekly range; symbol/interval/limit keys; independent candle copies; failed calls can retry |
| src/lib/yahooFinance.ts | Share only identical in-flight history requests including region/backtest/skipCache/format; preserve existing TTLs, retries and refresh behavior |
| src/pages/CryptoDetailPage.tsx | Remove FX dependency from raw weekly range fetch |
| src/pages/StockDetailPage.tsx | Reuse a fresh 60s public snapshot on revisits/timeframe changes; retain stale-while-refresh behavior, alias keys, enrichment and US feature gate; bounded entries; index constituent pages continue their original fetch; protect enrichment from wrong-symbol state |
| src/lib/detailCachePolicy.ts | Testable 60s freshness rule, rejects future timestamps |
| src/test/authResume.test.tsx | Same-DOM/local state preservation, failed hydration, guest visibility, teardown, real sign-out and stale startup race |
| src/test/detailPerformance.test.ts | Concurrent guest/auth-equivalent consumers, cache isolation, expiry, distinct keys, failed retry, Yahoo refresh-policy key separation and freshness boundary |
| AGENTS.md, roadmap.md, this report | Document the boundary, evidence and remaining validation |

No dependency, backend, permission, trading, balance, billing, subscription, advertising,
notification or native platform configuration changes. Initial/new-account ban/account
reconciliation remains guarded. A real SIGNED_OUT removes private content; token/session
failures do not acquire new privileges or expose previous-account state. No redirect loop
was introduced. No full-screen loading indicator is needed for silent same-user refresh.

## Before/after measurements

Chromium at 1280×1800, localhost Vite; actual public services and the requesting user's
restored signed-in session. First detail open reloads the app with fresh module caches;
repeated open navigates via Settings within the same runtime. 10s observation after the
heading appears. Default AI tab; one sample per cell, not a performance benchmark.
First title means heading visibility, **not** complete chart usability or first browser paint.
Network/provider timing varies; no cold-open performance gain is claimed.

| Mode/page | First heading before → after (ms) | Repeated heading before → after (ms) |
|---|---:|---:|
| Guest stock | 2,325 → 4,515 | 61 → 59 |
| Signed-in stock | 6,325 → 5,357 | 68 → 37 |
| Guest crypto | 75 → 61 | 32 → 70 |
| Signed-in crypto | 63 → 77 | 51 → 60 |

More reliable, directly attributable request reductions:

| Per-detail requests | Guest before → after | Signed-in before → after |
|---|---:|---:|
| Repeated stock metadata lookup | 1 → 0 | 1 → 0 |
| Repeated stock fundamentals function | 1 → 0 | 1 → 0 |
| First crypto history requests | 4 → 3 | 4 → 3 |
| Repeated crypto history requests within freshness window | 3 → 0 | 3 → 0 |

Baseline sample stock repeated metadata waits: guest 758ms / authenticated 327ms;
fundamentals 2,414ms / 2,417ms. Eliminated, not hidden. Different baseline sampling
rounds produced different overall times; all timings are examples, not guaranteed latency.
First crypto baseline weekly 267ms and duplicate 501ms (guest), 228ms and duplicate
462ms (signed in); after one weekly call 274ms / 244ms. Baseline repeated three history
responses arrived in 236–250ms; after zero REST history calls within freshness window.
Baseline typical payload: weekly ~9.9KB, 1m ~84.7KB, 5m ~86.5KB. Warm crypto saves
~181KB of history payload per visit. WebSocket live candles remain connected normally.

Whole-app observed request counts (include unrelated existing live polling/account reads):

| Mode/page | First before → after | Repeat before → after |
|---|---:|---:|
| Guest stock | 33 → 30 | 24 → 21 |
| Signed-in stock | 104 → 86 | 52 → 47 |
| Guest crypto | 6 → 5 | 5 → 2 |
| Signed-in crypto | 27 → 26 | 31 → 22 |

Do not attribute all these total differences to the patch. Live quote subscriptions,
provider delays, reconnects and account-specific reads affect counts. Unchanged guest
analytics 401s appeared in observations; analytics is out of scope and not modified.
After total response bytes over each observation: guest stock first/repeat 402,394/337,839;
guest crypto 181,636/546; signed-in stock 818,397/586,268; signed-in crypto 331,888/197,493.
No comparable complete baseline payload census was preserved, so no total bandwidth
improvement percentage is asserted. Sum of request durations is not total user wait.

Resume after: same delayed same-user auth notification at 300ms preserved original h1,
hash and sampled scrollTop. Before: h1 absent at 300ms and remounted later. No measured
Android cold-launch/warm-resume milliseconds or complete-page usable timing is available.

## Verification and limits

- `bunx vitest run`: **109 tests pass, 21 files**; focused tests include the eight new
  cache/resume checks plus stale hydration sign-out race.
- Preview compiler reports **build OK**. No manual web/native production build executed;
  the platform automatically compiles edits. Production release build is unverified here.
- Browser: real signed-in user and guests reached both detail pages; seven canvas elements
  found. Guest stock/crypto screenshots show usable price/history and controls after the
  observation window. Signed-in UI has an existing mandatory unclaimed daily reward popup;
  it obscures the screenshot. No reward was claimed or balance mutated to dismiss it.
  Signed-in underlying DOM/history loads and same-node preservation were verified; unobscured
  signed-in interaction and exact fully-usable timing remain unverified.
- No physical Android home/app-switch, network loss, actual expired refresh token, OS process
  death or WebView repaint check. Component preservation cannot recover a killed process.
- Test installed Android: navigate and scroll, change tabs, background 10s/5m, return; verify
  no screen removal and correct prices. Repeat on throttled/offline network and expired
  session; verify explicit sign-out safely removes private UI. Check stock aliases, NIFTY
  constituents, disabled US market, and repeat crypto after cache expiry.
- Get the latest source with `git pull`, then use **`npm run android:sync`** (includes native
  build and guarded `npx cap sync android`), and run the Android release on a phone. Do not
  use a web SEO build as the native payload. No app was published or store build uploaded.
- Capacitor reference: https://lovable.dev/blog/capacitor.

Conclusion: the reproduced React screen-removal mechanism and redundant warm-detail
requests are corrected with tests and browser evidence. A guest-only cold performance
regression and physical Android resume resolution are **not yet established/verified**.
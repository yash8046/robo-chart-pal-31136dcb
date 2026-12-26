# App rules (`src/`)

Read [../AGENTS.md](../AGENTS.md) first. The backend has [its own rules](../supabase/functions/AGENTS.md). Each line below is a rule with its reason; change the line together with the code.

## Practice trading and data

- Ask tradingLedger() (src/lib/localDb/storeAdapter.ts) where a trade belongs; never decide it from the plan in a screen. It throws LEDGER_UNAVAILABLE when it cannot check; show the message and stop, because a wrong guess wrote paid trades to the device.
- Orders the server keeps (limit, bracket, SIP) first call moveToCloudLedger(), because their cash and shares must be in the same ledger.
- Stored amounts are account rupees. currency 'USD' is a display setting; convert for display only.
- paper_trades.pnl holds the profit; realized_pnl is an empty old column.
- Time limits for requests are in lib/requestLimits.ts and apply everywhere through the fetch interceptor; a new read function gets a line there, an order, payment or AI call never does. A screen that can fail to load uses useAutoRetry() or ChartLoading.
- A failed load keeps the last data and offers a retry. Never replace a portfolio, plan or credit balance with zeros or the free plan because a request failed.
- F&O position names, live results and exit estimates come from lib/fno/positions.ts, order lists from lib/fno/orders.ts. Positions, orders and exits have one component each (FnoPositions, FnoOrders, FnoExitSheet) for phone and desktop.
- Exchange holidays come from src/lib/fno/config.ts (loadTradingHolidays, useTradingHolidays) and the shared tradingCalendar.ts; do not write a second list.
- countTradeMarkets() decides whether a trade is Indian or US from the stock list, never from the length or suffix of the symbol, because TCS and ITC were counted as US shares.
- Watchlists: read and change them only with useWatchlist(market). It knows the open list, the plan's limit and where guests are kept; a direct write to user_watchlist or localStorage skips all three.

## AI, credits and payments

- AI errors go through aiErrors.ts (aiErrorMessage, aiPausedError) and jobs through runAiJob(). Store an analysis only after a charged answer; the rule-based fallback is shown but never stored or charged.
- A checkout result is not a payment. Show success only after the server has verified it, and "activates shortly" while it is pending.
- Every plan with a renewal needs a way to cancel: Play Store and App Store page in the native apps, own button for website plans.
- Plan names come from planNames.ts; the database key 'pro' is Elite.
- Add new order, payment and AI functions to criticalRequests.ts, or a full-screen ad can cover them.

## Look and accessibility

- Text is at least 10px, icon buttons have an aria-label, screens have one h1 (sr-only if it is not visible).
- Use text-gain, text-loss, text-warning. A pale colour such as text-emerald-400 needs a darker partner for the light theme (text-emerald-700 dark:text-emerald-400), because pale text is unreadable on white.
- Gains and losses are written with signed(), signedPct() and changeTone() (lib/change.ts): one minus sign, and no colour or sign when nothing changed.
- Credits, bell and profile in a header are AccountActions; a segmented choice is ui/segmented; an on/off row in settings is SwitchRow. Do not build them again.
- Messages go through sonner. hooks/use-toast is only a wrapper for older calls.
- Motion lasts at most about 250 ms, never delays an action and ends with prefers-reduced-motion. Haptics come from lib/tapFeedback.ts; do not call haptics.selection() in a tab or switch.
- A badge needs a job: status, risk or money. "New", "Popular" and decorative counters are left out.
- An element at the lower edge that would float above the keyboard gets data-hide-with-keyboard.
- Show a dash and not 0 or 0% when there is nothing to calculate, such as a win rate without trades.
- Import lucide icons by name. Achievement icons come from src/lib/achievementIcons.ts, because the icons map pulls the whole library into the first load.
- Links from AI answers or other outside text open outside the app. Keep the native link guard (src/test/nativeLinkGuard.test.ts) until @capacitor/* is 8.5.1 or newer.

## Admin pages

- Use AdminPageHeader, AdminError, RefreshButton (components/admin/AdminPage.tsx), useAdminList, useConfirm and adminRpc, adminFunction, savedRows (lib/adminRequests.ts). savedRows treats 0 changed rows as a failure, because row level security hides a refused save.
- The menu in AdminLayout, the route in App.tsx and role_permissions in the database name the same roles; change all three.
- Settings that reach users at once (ads, flags, promos, releases) are edited as a draft and saved with one button; nothing is written while typing or dragging.
- Times use lib/localDateTime.ts and components/admin/cronSchedule.ts, because plain conversion moved releases by 5½ hours and jobs to the wrong day.
- Regional prices change only what is displayed; AI models are read-only because the server fixes them.

## Screens, charts and lifecycle

- Native iOS skips demographic onboarding via authenticated minimal setup; provider names, region/currency (seeded once by a read-only import of the account's saved region so existing Global accounts stay USD), appearance, avatars and chart UI stay device-local, while server-priced ledgers, billing, delivery preferences and access checks remain authoritative. Analytics is disabled on iOS to avoid optional telemetry collection.

- F&O displays use exchange prices from one source (useFnoLiveChain, useFnoLiveFutures, usePricedQuotes, useContractPrices) and show a dash without one, never a calculated premium; replay chart axes label bar opens while execution retains completion timestamps, preventing clock drift and interval offsets.

- Fullscreen ad preparation is demand-driven and deduplicated in flight; initialization, account refresh, dismissal and failed loads never refill caches, every interstitial goes through presentInterstitial (back-off after no-fill, one-hour expiry, kept for later when the user has moved on), while visible banners/native slots retain their existing lifecycle to avoid speculative requests.
- Notification Settings uses the same pure timing rules as scheduled functions so displayed stock-midday time cannot drift from dispatch.

- Public website styling is scoped through SeoLayout and website.css, with centralized storeLinks; native/app tokens and routing remain untouched to keep website refinements out of installed-app behavior.
- Public education stays on retained routes; source-labelled examples and deterministic editorial triage never certify facts or human review, and schema dates require explicit content evidence rather than render-time timestamps.

- Detail charts share a persistent canvas; update series without recreating charts on ticks, and fit only on a new context so zoom survives live updates.
- Initialized device-only replay registers offline availability; the global connectivity shield bypasses only that mounted workspace, leaving all online-only screens protected.
- Stock detail live bars use exchange trading days/hours and session-open buckets; retain accumulated raw OHLC across ticks and display-mode/currency changes so closed quotes cannot fabricate bars or erase extrema.
- Detail history ignores stale symbol/interval responses; non-native intervals aggregate real finer OHLCV, and selected-interval change uses that candle's open (stock daily uses previous close; stock period presets use period-start open), because substituted resolutions and 24-hour ticker changes mislabel the chart.
- Losing connectivity is silent; NoInternetOverlay appears only when the user acts while offline or the app starts offline, and its probe must target the backend because the native origin is served from the install bundle.
- Logos request only files listed in src/data/storedLogos.ts (regenerate with scripts/stored-logos.mjs) and retry failures or server lookups weekly, because storage records can outlive their files and guessing names caused thousands of failed requests a day.
- Below 1024px ReplayPanel is one screen: the chart takes what the pinned pills and order ticket leave, and contract, option chain, sessions and positions open as sheets (ReplaySheets, ReplayPositions). With onBack it hides the tab bar like the live terminal. It fills its host's height, so hosts must give it a definite height; desktop keeps the stacked page. What can be touched on the chart is FnoChartAnnotations for live and replay.
- Decorative motion plays a few cycles then rests, and feeds, tickers and polling stop while the app is hidden (usePageVisible) or their element is off screen, because one endless animation keeps the whole WebView redrawing at the screen's full refresh rate.
- Use currentUser() (src/lib/currentUser.ts) for the signed-in user's id; auth.getUser() is only for sign-in flows that must confirm the account with the server, because it holds the auth lock during a network call and stalls every other request at start-up.
- Store loaders (loadFromDB) are wrapped in coalesce() (src/lib/coalesce.ts): overlapping calls share one follow-up run that starts after they asked, because start-up asked for the same portfolio 4-6 times and older reads could land over newer ones.
- Pull to refresh renews data in place (algo:pull-refresh event, query invalidation, store reloads) and never reloads the document, because a reload restarts sign-in, plans, ads and native plugins.

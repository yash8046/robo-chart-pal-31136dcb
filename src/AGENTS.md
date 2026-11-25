# Frontend architecture

- Native iOS skips demographic onboarding via authenticated minimal setup; provider names, region/currency (seeded once by a read-only import of the account's saved region so existing Global accounts stay USD), appearance, avatars and chart UI stay device-local, while server-priced ledgers, billing, delivery preferences and access checks remain authoritative. Analytics is disabled on iOS to avoid optional telemetry collection.

- F&O displays use one server pricing instant per quote across chain, futures, ticket and positions; replay chart axes label bar opens while execution retains completion timestamps, preventing clock drift and interval offsets.

- Fullscreen ad preparation is demand-driven and deduplicated in flight; initialization, account refresh and dismissal never refill caches, while visible banners/native slots retain their existing lifecycle to avoid speculative requests.
- Notification Settings uses the same pure timing rules as scheduled functions so displayed stock-midday time cannot drift from dispatch.

- Public website styling is scoped through SeoLayout and website.css, with centralized storeLinks; native/app tokens and routing remain untouched to keep website refinements out of installed-app behavior.
- Public education stays on retained routes; source-labelled examples and deterministic editorial triage never certify facts or human review, and schema dates require explicit content evidence rather than render-time timestamps.

- Detail charts share a persistent canvas; update series without recreating charts on ticks, and fit only on a new context so zoom survives live updates.
- Initialized device-only replay registers offline availability; the global connectivity shield bypasses only that mounted workspace, leaving all online-only screens protected.
- Stock detail live bars use exchange trading days/hours and session-open buckets; retain accumulated raw OHLC across ticks and display-mode/currency changes so closed quotes cannot fabricate bars or erase extrema.
- Detail history ignores stale symbol/interval responses; non-native intervals aggregate real finer OHLCV, and selected-interval change uses that candle's open (stock daily uses previous close; stock period presets use period-start open), because substituted resolutions and 24-hour ticker changes mislabel the chart.
- Progress sync is subscription-gated via lib/cloudSyncPolicy.ts and public.can_cloud_sync(): local-first versions mark database calls (x-sync-policy); free accounts keep progress on device (deviceProgress.ts), paid mirror it; unmarked calls keep cloud behaviour and credits stay cloud, so older versions never break.

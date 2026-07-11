# Stock Details & AI Analysis Refactor

Six-part refactor. I'll present the plan; you approve, I build.

## 1. Prune Stock Detail tabs

Remove **Fundamentals, Financials, News, Events** from `StockDetailPage.tsx`:
- Delete tab entries, panels, and imports.
- Delete files: `StockDetailFundamentals.tsx`, `StockDetailFinancials.tsx`, `StockDetailNews.tsx`, `StockDetailEvents.tsx`.
- Delete `useFinnhub.ts` hook and `supabase/functions/finnhub-proxy/` (only used by these tabs — will verify no other refs before deletion).
- Delete `supabase/functions/yahoo-stock-details` + `useStockDetails` hook if only used by removed tabs (will verify).

Remaining Stock tabs: **AI Insights, Technicals, Overview** (whatever else exists — will confirm during exploration; scope of this plan is only the four tabs you listed).

## 2. Default to AI Insights

- Initial active tab = `ai-insights` on every fresh mount of a stock symbol.
- Within a session (while page stays mounted or user switches between tabs), remember last tab via component state — but on remount / new symbol, reset to AI Insights.
- No `localStorage` persistence of tab choice.

## 3. Crypto Detail parity

Restructure `CryptoDetailPage.tsx` to use the same `StockDetailTabBar` with three tabs:
- **AI Insights** (default) — reuse existing crypto AI analysis component.
- **Technicals** — port `StockDetailTechnicals` to crypto candles (already uses OHLCV, generic).
- **Fundamentals** — new `CryptoDetailFundamentals.tsx` showing: market cap, circulating supply, max supply, total supply, FDV, 24h volume, 24h high/low, ATH, ATL, price change %. Fields with missing values are hidden, not shown blank. Source: existing Binance/CoinGecko calls — will use whatever the current `useCryptoData` hook exposes and add a small CoinGecko `/coins/{id}` proxy edge function only if needed for supply/FDV data.

## 4. Background AI analysis (highest priority)

Current: `useStockAIAnalysis` / `useAIAnalysis` fire an edge function invocation from the component; unmount aborts nothing today (fetch doesn't abort on unmount, but the component-level `setState` is discarded and no result is persisted, so the analysis is effectively "lost").

New architecture — **detached job runner**:

```text
Component ──dispatch──▶ aiJobRunner (module singleton)
                              │
                              ├── invokes edge fn (fire-and-forget, no AbortSignal tied to component)
                              ├── on completion: writes to localStorage cache (§5)
                              ├── on completion: fires local notification if user not viewing (§6)
                              └── exposes subscribe(symbol) so a re-mounted component can attach
```

- Runner lives at `src/lib/aiJobRunner.ts`. Keeps a `Map<symbol, Promise>` of in-flight jobs.
- `useStockAIAnalysis` / `useAIAnalysis` refactored to: check cache → check runner for in-flight job → subscribe; otherwise call `aiJobRunner.start(symbol)`.
- Unmount / back / navigation: does NOT cancel the job. The promise resolves in the background and writes to cache.
- App backgrounded / closed: on web, browser tab lifecycle may still kill the fetch — that's a platform limit. On **Capacitor (Android)**, the WebView survives backgrounding, so the fetch completes normally. On full app kill, no runtime can guarantee completion without a server-side job queue. I'll note this honestly; the runner covers all realistic in-session cases.

  Optional escalation (not in this pass unless you ask): move AI generation to a Supabase edge function that writes result to a `ai_analyses` table, and poll on next open. Say the word and I'll add it.

## 5. Local AI cache

`src/lib/aiAnalysisCache.ts`:

```ts
{ symbol, assetType, generatedAt, expiresAt, aiVersion, payload }
```

- Key: `aiCache:v2:${assetType}:${symbol}`.
- Default TTL: **6 hours** (configurable via `AI_CACHE_TTL_MS` constant at top of file — easy to tune).
- `AI_VERSION` constant bumps invalidate all older entries.
- On stock/crypto open:
  - Valid cache → render immediately, no regenerate.
  - Expired cache → show stale badge + **"Generate New AI Analysis"** button. Expired data is NOT shown as current — either hidden or clearly marked "Last analysis (expired)". I'll go with **hide + CTA** to match your wording ("Expired analyses should not be displayed as current").
  - No cache → show "Generate AI Analysis" CTA (existing behavior).

Existing crypto cache in `useAIAnalysis.ts` (`aiCache:crypto:v1:`) will be migrated to the new unified module.

## 6. Local notifications

Use `@capacitor/local-notifications` (already reasonable to add; not currently installed — will `bun add` it).

- `aiJobRunner` on completion checks: is current route `/stock/${symbol}` or `/crypto/${symbol}` AND tab === `ai-insights`? If yes → no notification. Else → schedule local notification.
- Notification payload: `{ symbol, assetType }` in `extra`.
- Tap handler (registered once at app boot in `src/lib/pushNotifications.ts` or a new `src/lib/localNotifications.ts`) navigates via HashRouter to `#/stock/${symbol}?tab=ai-insights`.
- StockDetailPage reads `?tab=` query on mount to jump straight to AI Insights (already the default, but query param ensures deep-link correctness even if defaults change).
- Dedup: runner tracks `notifiedJobs: Set<jobId>` so re-subscription can't double-fire.
- Web fallback: use `Notification` API if `Capacitor.isNativePlatform()` is false and permission granted; otherwise silently skip.

## Files touched

**Delete:** 4 tab components, `useFinnhub.ts`, `supabase/functions/finnhub-proxy/`, possibly `yahoo-stock-details` + `useStockDetails`.
**Create:** `src/lib/aiJobRunner.ts`, `src/lib/aiAnalysisCache.ts`, `src/lib/localNotifications.ts`, `src/components/CryptoDetailFundamentals.tsx`, `src/components/CryptoDetailTechnicals.tsx` (thin wrapper).
**Edit:** `StockDetailPage.tsx`, `CryptoDetailPage.tsx`, `useStockAIAnalysis.ts`, `useAIAnalysis.ts`, `App.tsx` (register notification tap handler), `package.json` (+ `@capacitor/local-notifications`).

## Open questions

1. **Cache TTL default** — I'll use **6 hours**. OK, or prefer 1h / 12h / 24h?
2. **Server-side background job fallback** — for the "user fully kills app mid-generation" edge case, do you want the Supabase-backed job queue too, or is the in-memory runner enough for v1?
3. **Any other stock tabs to keep** besides AI Insights / Technicals / Overview? (I'll enumerate what exists during implementation and keep everything not in your removal list.)

Approve and I'll ship it. If (1) or (2) need different answers, tell me now.

# Programmatic SEO (pSEO) Architecture for Algo Insight

This is a very large build. I'll deliver it in phases so each ships working, indexable pages before moving on. **This plan covers scope, architecture, and Phase 1 implementation** — I'll ask before starting each subsequent phase.

## Reality Check First

A few hard constraints on the current stack that shape the plan:

1. **Vite SPA + HashRouter** (per project memory, required for Capacitor WebView). Hash URLs (`/#/stocks/aapl`) are **invisible to Google**. To rank, SEO pages must use clean paths (`/stocks/aapl`) served as real HTML.
2. **No SSR runtime** on Lovable hosting — it serves static files + SPA fallback. So "SSR" isn't available; we use **prerendering (SSG) at build time** + an on-demand HTML generator edge function for the long tail.
3. **Capacitor app must keep HashRouter.** Solution: web build uses `BrowserRouter` for SEO paths; Capacitor build keeps `HashRouter`. Router is chosen at runtime via `Capacitor.isNativePlatform()`.
4. **"Hundreds of thousands of pages"** cannot all be prerendered at build time (build would take hours). Strategy: prerender the top ~2–5k high-value pages; generate the rest on-demand via an edge function that returns cached HTML and stores it in Supabase Storage (acts like ISR).
5. **Content quality gate.** Google penalises thin/duplicate pSEO. Every template must weave in *real* per-asset data (price history, indicators, fundamentals, AI summary) — no lorem-ipsum filler. Pages with insufficient data get `noindex` until data is available.

## Architecture

```text
                    ┌─────────────────────────────────┐
                    │  Supabase (source of truth)     │
                    │  stocks, crypto, indices,       │
                    │  indicators, strategies,        │
                    │  seo_pages (registry)           │
                    └────────────┬────────────────────┘
                                 │
        ┌────────────────────────┼────────────────────────┐
        │                        │                        │
┌───────▼────────┐      ┌────────▼─────────┐    ┌─────────▼──────────┐
│ Build-time SSG │      │ On-demand HTML   │    │ Sitemap generator  │
│ (top ~3k URLs) │      │ edge function    │    │ edge function      │
│ vite-ssg       │      │ (long tail, ISR) │    │ (chunked, indexed) │
└───────┬────────┘      └────────┬─────────┘    └─────────┬──────────┘
        │                        │                        │
        └────────────────────────┼────────────────────────┘
                                 │
                    ┌────────────▼─────────────┐
                    │  Static HTML in /dist +  │
                    │  Supabase Storage cache  │
                    │  Served via SPA fallback │
                    └──────────────────────────┘
```

### Route split (web only)

| Path | Purpose | Rendering |
|---|---|---|
| `/stocks/:ticker` | Stock asset page | Prerendered (top 500) + on-demand |
| `/stocks/:ticker/:analysis` | RSI, MACD, price-prediction, etc. | On-demand |
| `/crypto/:slug` | Coin page | Prerendered (top 200) + on-demand |
| `/etf/:ticker`, `/indices/:slug` | Fund/index page | Prerendered |
| `/compare/:a-vs-:b` | Comparison | On-demand |
| `/strategy/:slug`, `/indicator/:slug` | Educational hubs | Prerendered (finite set) |
| `/sector/:slug`, `/exchange/:slug`, `/market/:region` | Category hubs | Prerendered |
| `/app/*` | Existing authed app (dashboard, watchlist, trade, settings, admin) | SPA (noindex) |

Existing routes move under `/app/*` so the root becomes the SEO surface. A redirect keeps old links working.

## Phase Breakdown

### Phase 1 — Foundation *(this delivery)*

- Runtime router switch: `BrowserRouter` on web, `HashRouter` on Capacitor.
- `HelmetProvider` + per-route `<Helmet>` with title, description, canonical, OG, JSON-LD.
- New `seo_pages` table (slug, kind, title, description, last_generated_at, indexable) + RLS + grants.
- Sitemap edge function `generate-sitemap` producing `sitemap.xml` + `sitemap-stocks.xml`, `sitemap-crypto.xml`, `sitemap-indicators.xml`, `sitemap-strategies.xml`. Served via SPA route + also written to Storage nightly by cron.
- `robots.txt` updated: allow all, disallow `/app/admin`, `/app/settings`, `/api`, `/auth`.
- One live template — **`/stocks/:ticker`** — wired to Yahoo Finance data, technicals, AI insight, FAQs, internal links, breadcrumbs, FinancialProduct + BreadcrumbList + FAQPage JSON-LD. 1000+ words assembled from real data (no filler).
- Prerender pipeline: `scripts/prerender.ts` using `vite-ssg` to build top 100 tickers as a proof of pipeline (expand later).
- Move existing app routes under `/app/*` with 301-style redirects from old paths.

### Phase 2 — Coverage expansion
- `/crypto/:slug`, `/etf/:ticker`, `/indices/:slug` templates.
- Sub-analysis routes: `/stocks/:ticker/{rsi,macd,moving-average,support-resistance,bollinger-bands,fibonacci,price-prediction,paper-trading,backtest}`.
- Expand prerender list to top 500 stocks + 200 crypto + all indices/ETFs/indicators/strategies.

### Phase 3 — Comparisons, sectors, exchanges, markets
- `/compare/:a-vs-:b` (generated on-demand, cached).
- `/sector/:slug`, `/exchange/:slug`, `/market/:region` hub pages with faceted lists and internal links.

### Phase 4 — On-demand ISR + dynamic OG images
- Edge function `render-seo-page` that returns HTML for any long-tail URL and caches to Storage with 24h TTL.
- Edge function `og-image` generating branded 1200×630 PNG per asset (ticker, price, change, logo).
- Wire hosting SPA fallback to check Storage cache before falling back to `index.html`.

### Phase 5 — AI-driven keyword expansion
- Nightly job pulls Search Console impressions (via existing `google_search_console` connector) + trending assets, inserts new rows into `seo_pages` for high-value queries, and triggers regeneration.

## Technical details

- **Prerendering**: `vite-ssg` (works with our existing Vite 5 + React 18 stack). Only enabled for `bun run build:web`, not the Capacitor build.
- **Router**: `src/App.tsx` picks router by `Capacitor.isNativePlatform()`. Single source of truth for routes.
- **Head**: `react-helmet-async`. Each SEO page component owns its own tags; canonical always self-references `https://algoinsight.in{pathname}`.
- **Content assembler**: `src/lib/seo/contentBuilder.ts` — takes asset data + technicals + AI insight and produces sections (overview, performance, technicals, financials, similar, FAQs, education). Word-count guard: pages under 900 words emit `<meta name="robots" content="noindex">` until data fills in.
- **Sitemaps**: chunked at 40k URLs each; `sitemap.xml` is the index; per-type child sitemaps generated from `seo_pages` table.
- **Internal linking**: `getRelatedAssets(symbol)` helper picks 6–8 links from same sector/exchange/market cap band; comparison links to top peers.
- **Structured data**: shared `src/lib/seo/schema.ts` builders for `FinancialProduct`, `BreadcrumbList`, `FAQPage`, `Article`, `WebSite`+`SearchAction`, `Organization`.
- **Compliance**: all AI text follows existing rules from project memory — BULLISH/BEARISH/NEUTRAL BIAS only, "AI Insight" labelling, no targets, no buy/sell recommendations. FAQ answers reviewed for the same.
- **Perf**: charts lazy-loaded below the fold; hero content SSR'd inline; images `loading="lazy"` except LCP; responsive `<img srcset>`.

## What I will NOT do without confirmation

- Change existing authed routes' behaviour beyond mounting them under `/app/*` with redirects.
- Publish AI copy that could read as advisory (kept observational per compliance memory).
- Add a new hosting layer or migrate off Vite/SPA.
- Prerender > 100 pages in Phase 1 (keeps build time sane; expanded in Phase 2 once pipeline proves out).

## Ask before I start

Confirm three things and I'll begin Phase 1:

1. **OK to move existing pages under `/app/*`** (with redirects from old paths so no links break)? This is required so `/stocks/aapl` etc. can be the crawlable root surface.
2. **OK to add `vite-ssg` and a separate `build:web` script** used by Lovable hosting, while `bun run build` for Capacitor stays untouched?
3. **OK to prerender ~100 top tickers in Phase 1** (proof of pipeline), expanding to 500+ in Phase 2?

Once you confirm, I'll ship Phase 1 end-to-end in one go.

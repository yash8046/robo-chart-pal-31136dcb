# Price data source map

Trace of every surface that displays a price, and the feed it reads. ZS parity: **Groww (upstream) first**, Yahoo Finance as explicit fallback for coverage gaps. Crypto stays on Binance (neither Groww nor Yahoo covers it well). The helper that enforces the Groww-first routing + tags every price with its source is [`src/lib/priceSource.ts`](./priceSource.ts).

## Equities (NSE / BSE)

| Surface | Primary feed | Fallback | Notes |
|---|---|---|---|
| Portfolio positions refresh | **Groww** `market-data action: 'quotes'` (batched) | Yahoo per-symbol | via [`usePositionPriceRefresh`](../hooks/usePositionPriceRefresh.ts) → [`fetchPrices`](./priceSource.ts). Source is stored on each position and badged in the UI (G / Y). |
| Watchlist tiles | **Groww** `market-data action: 'quotes'` | — | via [`useWatchlistQuotes`](../hooks/useWatchlistQuotes.ts) → `getStockQuotes`. |
| Stock detail page quote | **Groww** `market-data action: 'quote'` | — | Single-symbol equivalent. |
| Stock detail market depth | **Groww** `tr_live_book` (CASH) | **localStorage snapshot** (ZS-parity after-hours) | [`OrderBookDepth`](../components/stocks/OrderBookDepth.tsx). |
| Stock detail chart (intraday) | **Groww** `charting_service` v4 | Yahoo historical | via `market-data action: 'chart'` in [`stocksApi.ts`](./stocks/stocksApi.ts). |
| Stocks search (any ticker) | **Local** `watchlist_stocks` table | **Groww** `search/v3/query/global/st_query` | via `market-data action: 'search'` once local hits < 4. |
| SIP live prices | Groww when the SIP target is NSE | Yahoo | [`useSipLivePrices`](../hooks/useSipLivePrices.ts). |

## F&O (NSE / BSE options & futures, MCX commodities)

| Surface | Primary feed | Fallback | Notes |
|---|---|---|---|
| Live chain (strikes, OI, IV) | **Groww** `fno-live` + `fno-stream` | model premiums (Black-Scholes) when feed is unavailable | [`useFnoLiveChain`](./fno/liveChain.ts), [`useFnoBatchTicks`](./fno/batchStream.ts). Admin kill switch surfaces a typed-unavailable state. |
| Live futures board | **Groww** `fno-live` operation `futures` | — | Same client; batched per underlying. |
| F&O contract search | **Groww** `search/v3/query/global/st_query` via `market-data action: 'search'` | **Groww** `st_query_global_v3`, then **Upstox** `search/open/v1` (server); live chain and futures list (app) | [`useFnoSearch`](../hooks/useFnoSearch.ts). Options around the price come from the live chain. Contracts are never calculated. |
| F&O chart (candles) | **Groww** `charting_service` v4 | Yahoo (`GC=F`, `SI=F`, `CL=F`, `NG=F`, `HG=F` for MCX gaps) | [`FnoTerminalChart`](../components/fno/terminal/FnoTerminalChart.tsx). |
| F&O market depth | **Groww** `stocks_fo_data/tr_live_book` (NSE/BSE) or `commodity_fo/tr_live_book` (MCX) | **localStorage snapshot** | [`FnoDepthInline`](../components/fno/FnoDepthInline.tsx). |
| Replay dataset ingest | Upstream `charting_service` | Yahoo per-underlying | Server-side only. |

## Indices

| Surface | Primary feed | Fallback | Notes |
|---|---|---|---|
| NIFTY / SENSEX / BANKNIFTY / FINNIFTY / MIDCPNIFTY / BANKEX | **Groww** `market-data action: 'indices'` (batched) | — | [`useIndexQuotes`](../hooks/useIndexQuotes.ts). |
| US indices (DJI, SPX, NDX) | **Yahoo** `^DJI`, `^GSPC`, `^IXIC` | — | Groww does not cover US indices. |
| Metals / commodities (spot gold, silver, oil) | **Yahoo** `GC=F`, `SI=F`, `CL=F`, `NG=F` | — | Groww's `commodity_fo` covers MCX futures only, not spot. |

## Crypto

| Surface | Primary feed | Fallback | Notes |
|---|---|---|---|
| Crypto quotes / watchlist / positions | **Binance** (`fetchAllTickers`) | — | Groww doesn't quote crypto. Yahoo coverage of altcoins is poor. |
| Crypto charts | **Binance** klines (`fetchKlines`) | — | |

## Source tag catalogue

Every `PricedResult` from [`fetchPrices`](./priceSource.ts) carries one of these tags, which the UI renders as a badge:

- `groww-upstream` — Groww `tr_live_book` / `quotes` / `indices` returned a live number. Badge: **G** (primary color).
- `yahoo-finance` — Groww returned empty / errored and Yahoo filled the gap, **or** the symbol is US-only (no Groww coverage). Badge: **Y** (warning color).
- `cache` — Depth / book components fall back to a persisted localStorage snapshot after market close. Badge: **After hours · 23 min ago**.
- `unavailable` — Both sources failed. No badge; price reads as `—`.

## Where to change routing

To add a new asset class with its own routing, extend `fetchPrices` in [`priceSource.ts`](./priceSource.ts) with an extra partition branch and add a new `PriceSource` tag value. Update this doc and the badge switch in Portfolio.

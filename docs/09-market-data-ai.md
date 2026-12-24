# 09 — Market Data & AI

> Written in October 2026 and corrected in December 2026. Current overview: [ARCHITECTURE.md](../ARCHITECTURE.md).

## Sources [REPO]
| Data | Source | Path |
|---|---|---|
| Stock quotes/charts | Yahoo Finance (chart, spark, quoteSummary) | `yahoo-finance`, `yahoo-finance-fundamentals`, `_shared/market/*` |
| Batch prices for jobs | Yahoo spark, ≤20 symbols/request | `_shared/market/batchQuotes.ts` |
| Symbol resolution | stock master exchange (no blind suffixes) | `_shared/market/symbols.ts` |
| Crypto | Binance REST (history, ticker) + WebSocket (live) in the client; `data-api.binance.vision` fallback on server | `src/lib/binanceApi.ts`, `paper-trade` |
| FX | live mid-market rate, 60 s refresh | `src/lib/exchangeRate.ts` |
| Movers | `market-movers` (3 min cache) | |
| Logos | `fetch-stock-logos`, `stock_logo_domains` | |
| Base URLs | configurable in `api_settings` via `_shared/apiSettings.ts` | |

Caching: `stock_quotes_cache` (daily cleanup), in-isolate memo (`_shared/cache`), client caches (10 min AI, 3 min movers).

Failure policy: missing prices are reported, never treated as zero/not-moving; trade path returns 503 when no fresh price.

## AI [REPO]
- Gateway: Lovable AI Gateway, model fixed in `_shared/ai/modelPolicy.ts`.
- Functions: `ai-analysis` (jobs in `ai_analysis_jobs`, unlocks), `algo-bot`, `compare-charts`, `explain-chart`, `explain-trade`, `nl-to-strategy`, `ai-explanation`.
- Metering: `consume_credits_v2`, `ai_usage` (tokens/cost), `ai_daily_quotas` + `check_ai_daily_token_quota`, `ai_rate_limits` + `check_rate_limit`, cache `ai_insights_cache`.
- Compliance: outputs are observational only (BULLISH/BEARISH/NEUTRAL bias); no buy/sell recommendations, targets, stop losses or guarantees (SEBI/SEC non-advisory).

## Findings
- `ai-explanation` needs a signed-in user since October 2026.
- Yahoo is unofficial; crumb/cookie changes (noted in `validate-stock-fundamentals`) can break fundamentals. No contractual SLA.
- Binance delistings require periodic `exchangeInfo` review (2026-10 incident).

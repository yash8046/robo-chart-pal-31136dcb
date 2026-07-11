# Stock Detail Tabs Expansion — Yahoo + Finnhub + NSE

Extend the existing sticky tab bar (Overview / Technicals / AI Insights) with five new tabs, delivered in three phases so each phase ships something usable.

## Phase 1 — Yahoo Fundamentals + Financials (no new API keys)

New edge function `yahoo-quote-summary` that proxies Yahoo's `quoteSummary` endpoint with modules:
`summaryDetail, defaultKeyStatistics, financialData, assetProfile, incomeStatementHistory, balanceSheetHistory, cashflowStatementHistory, incomeStatementHistoryQuarterly, balanceSheetHistoryQuarterly, cashflowStatementHistoryQuarterly, earnings`.

- 10 min server cache (matches existing Yahoo cache tier).
- Region-aware suffix (`.NS` for India) reusing existing helpers.

Two new tabs added to `StockDetailTabBar`:

- **Fundamentals** (`StockDetailFundamentals.tsx`) — Company profile card (sector, industry, employees, website, description), Valuation grid (Market Cap, P/E, Forward P/E, EPS, PEG, Price/Book), Trading grid (Beta, 52W High/Low, Avg Volume, Div Yield, Payout Ratio), Growth grid (Revenue growth, Earnings growth, Profit margin, ROE).
- **Financials** (`StockDetailFinancials.tsx`) — Segmented toggle: Income Statement / Balance Sheet / Cash Flow. Second toggle: Annual / Quarterly. Renders last 4 periods as horizontally scrollable columns with INR-formatted rows (Revenue, Gross Profit, Operating Income, Net Income, EPS for IS; Total Assets, Total Liab, Equity, Cash for BS; Operating/Investing/Financing CF for CF).

All amounts run through `formatMoneyINR` with lakh/crore compaction for India and M/B for US.

## Phase 2 — Finnhub News + Events (needs Finnhub API key)

Requests `FINNHUB_API_KEY` via `add_secret` (free tier at finnhub.io/register).

New edge function `finnhub-proxy` with actions:
- `company-news` (symbol, from, to) — last 14 days.
- `earnings-calendar` (symbol) — next 90 days.
- `insider-transactions` (symbol).
- `recommendation-trends` (symbol).
- `stock-splits` + `stock-dividends` (symbol).

24 h server cache per action; symbol stripping (`.NS` → `.NS` maps to `NSE:` prefix for Finnhub).

Two new tabs:

- **News** (`StockDetailNews.tsx`) — Card list with source, headline, summary, image thumb, relative time, external-link tap. Empty state if Finnhub returns none.
- **Events** (`StockDetailEvents.tsx`) — Timeline: upcoming earnings (date, EPS estimate), recent dividends, splits, insider transactions (name, shares, transaction type, value), analyst recommendation trend bar (strong buy → strong sell counts, last 3 months).

## Phase 3 — NSE F&O tab (India only)

New edge function `nse-option-chain` that handles NSE's cookie/header requirement:
1. GET `https://www.nseindia.com/` to seed cookies.
2. Reuse `Set-Cookie` on GET `option-chain-indices?symbol=…` or `option-chain-equities?symbol=…`.
3. Standard browser UA + `Accept`/`Referer` headers.
4. 60 s cache. Retry once on 401/403 (cookie expiry).

New **F&O** tab (`StockDetailFO.tsx`), only shown when `marketRegion === 'IN'` and symbol is F&O-eligible:
- Expiry dropdown.
- Spot price + ATM strike highlight.
- Two-column strike ladder (Calls | Strike | Puts) with OI, Chg in OI, IV, LTP.
- Header pills: Total Call OI, Total Put OI, PCR, Max Pain.

## Tab bar order after all phases

`Overview · Technicals · Fundamentals · Financials · News · Events · F&O (IN only) · AI Insights`

## Technical notes

- All new tabs render lazily (only mount when active) to keep initial paint fast.
- Each tab has its own loading skeleton and error state; errors don't break sibling tabs.
- News/Events/F&O tabs are gated behind `import.meta.env` feature flags so Phase 1 can ship without Finnhub/NSE code paths active.
- No changes to existing Overview / Technicals / AI Insights.
- Compliance: News summaries shown as-is (source attributed); no AI-generated buy/sell language added anywhere.

## Rollout

Ship Phase 1 first (no secrets needed, immediate value). Then I'll request the Finnhub key for Phase 2. Phase 3 last since NSE scraping is the most fragile.

Reply "go" to start Phase 1, or tell me to reorder / drop anything.

# Additive stock F&O and refresh tiers

## Existing functionality preserved
Columns/Kagi, the chart factory/menu/persistence, replay clock/engine/ledger and saved-session flow are retained. This change extends the existing live-market analytical practice path; no option-chain scraping or real-money orders.

## Official metadata
218 stock rows joined from ordinary public downloads:
- https://nsearchives.nseindia.com/content/fo/fo_mktlots.csv — retrieved 31 October 2026; month columns Nov/Dec 2026 and Jan 2027.
- https://nsearchives.nseindia.com/content/fo/NSE_FO_SosScheme.csv — header generated 30 October 2026; month-specific EQUITY strike schedules.
- Expiry: https://nsearchives.nseindia.com/content/circulars/FAOP68589.pdf — last Tuesday monthly; shared holiday adjustment retained.
- Option tick: FAOP70382; future tick: FAOP67134, both at the same official circular URL prefix.

Public metadata is used for practice configuration, not a claim of exchange quote redistribution rights. All stock rows are marked due for review. Each month retains its lot and published strike steps; the model ladder uses the smallest published interval, not a claim that every model strike is listed. Missing later months are not tradable. SBIN 750, RELIANCE 500; HDFCBANK 650 Nov/Dec and 750 Jan. Existing index rows were not overwritten. Existing positions/orders retain recorded lot quantities; replay contracts retain dataset sizes.

## Pricing and cost
Stock volatility uses the sample standard deviation of up to 30 completed close-to-close log returns, at least 20 returns, annualized by sqrt(252). Current daily bars are excluded. Missing/nonpositive/stale stock history returns unavailable, never India VIX or fabricated stock IV. Shared server IV and month-end option/future tick inputs reach the frontend via the quote; chain, strategy and server fills use the same Black-Scholes path.

Historical inputs cache six hours in bounded memory and existing stock_quotes_cache storage. One-flight deduplicates same-isolate requests. Cold-isolate cache misses can still overlap; there is no new global lease/service. Spot quote cache is ten seconds per warm instance; no new price timestamps are fabricated. Stock selection fetches only requested instruments, never the full universe. Position cards may request each distinct owned instrument; no request per strike.

Open-market defaults: Free 30s (120 function requests/hour/view), Pro/Elite 5s (720/hour/view); underlying warm-cache TTL is 10s so effective provider freshness may be slower than UI polling. Existing global interval acts as a floor. Closed/degraded minimum 60s; background interval polling stays paused. Admin flags: free_chain_poll_seconds, pro_chain_poll_seconds, fno_degraded_poll_seconds, fno_free_replay_dates. Free new-session catalogue access defaults to two latest eligible distinct dates; paid all available dates. Existing owned sessions remain resumable. Replay engine speeds remain server-enforced 1x/12x. Catalogue/date validation does not add queries on checkpoints.

## Database / files
Applied additive contract_months/source_url/source_retrieved_at columns on fno_instrument_specs through migration 0027. Seeded 218 stocks and four feature flags using data tools. Existing grants/policies retained.

Shared options: instruments, catalogImport, volatility, quote, chain, settings. API: fno-paper, fno-ai-insight and catalogue policy in fno-replay (engine unchanged). Frontend: F&O runtime/settings/quote hooks, grouped AppSelect, market header, expiry-aware ticket/strategy, futures board, admin controls. Test: src/test/fnoStockTiers.test.ts plus existing chart/order/replay suites.

## Deployment and upkeep
Deploy fno-paper, fno-check-orders, fno-ai-insight, fno-replay and fno-settle-expiries after shared pricing changes. Existing managed environment/auth only; no new secret, provider or service. Review the two official files monthly using the offline catalogImport helper, update admin contract-month values and review date; do not silently invent future contract sizes. Trading hours and settlement jobs remain unchanged.

## Verification limits
Real SBIN/HDFCBANK/RELIANCE underlying quotes and stock historical IV read through signed-in UI. HDFCBANK January chain/ticket displayed 750 units; a DAY limit was queued, its fund lock observed and cancellation returned the funds. Strategy and mobile layout checked. Market orders, bracket exits and device delivery await an open session; no clock/price bypass. Production historical contract data remains unconnected; live stock metadata is not injected into replay. Optional paired replay layout was not added.
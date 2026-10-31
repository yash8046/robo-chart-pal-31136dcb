# Additive stock F&O and plan refresh tiers

## Preserve what exists
Columns and configurable Kagi are already implemented with persisted selection and shared-scale overlays. Verify them rather than duplicate them. Keep the existing F&O ticket, positions, orders, strategies, isolated replay accounts, historical datasets and server replay engine intact.

## Additions
1. Populate the existing admin-editable instrument catalogue from a verified public NSE securities/contract file. Preserve existing index rows; add eligible stocks, source evidence and “due for review” dates. Do not invent missing lot sizes or exchange metadata. If a source cannot be retrieved, document that blocker and leave unsupported instruments unavailable.
2. Group the existing searchable instrument picker into Indices and Stocks. Reuse catalogue lot sizes, strike/tick steps and expiry rules across the chain and server-priced practice orders. Existing positions retain their original contract size.
3. Calculate stock volatility from completed historical underlying closes through one shared pure helper. Reuse the existing underlying-price provider, cache history separately from live quotes, and use the same volatility input for chain, strategy and server fills. Do not scrape option chains or substitute index volatility for missing stock history.
4. Add admin-editable Free and Pro/Elite chain refresh intervals, with a slower degraded fallback and paused background polling. Retain actual source timestamps. Preserve existing replay speed limits (Free 1x, Pro/Elite 12x) and add configurable Free date access using the existing server entitlement check; paid users retain all available dates.
5. Test catalogue parsing, stock pricing/volatility, refresh tiers and date access. Check signed-in stock selection, chain/ticket/strategy consistency, chart persistence and overlays, and existing replay flows. Deploy only affected functions.

## Technical scope
Extend the existing shared options modules, `fno-paper`, F&O configuration/quote hooks, market picker and admin controls. Use current database policies and server-validated plans; seed rows through database tools, not a data-only migration. No new backend service, separate wallet, third-party catalogue or replay rewrite.

## Optional layout
Leave replay single-pane by default and unchanged in this smallest implementation; a paired chart must only be added if actual historical contract bars exist for the same session clock.

## Verification limits
Real market-hours fills and device notifications cannot be verified while exchanges are closed. Report metadata retrieval, missing historical data and live/device checks honestly; synthetic fixtures remain test-only.
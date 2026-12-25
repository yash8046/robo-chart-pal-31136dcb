# F&O price discrepancy investigation — 4 November 2026

> Replaced in December 2026: live screens and fills now use exchange prices only, see [F&O and replay](ARCHITECTURE.md#fo-and-replay). The text below is history.

## Findings and fixes
- Chain used the provider observation instant, while futures, tickets, strategies and position marks used the device's current render time. Quotes now carry a server `pricedAt` instant and all frontend values reuse it. `asOf` remains the original provider timestamp and is displayed separately. Older quotes fall back to their observation timestamp; an unknown instant is not replaced by a guessed time.
- Replay metadata omitted effective tick defaults when the underlying payload did not specify ticks. Those defaults are now resolved once into dataset metadata, preventing later catalogue changes from rounding the chain differently from contract bars.
- Replay chains recentered 40 strikes around current spot before filtering listed contracts, potentially hiding existing contracts after large moves. They now price exactly the listed strikes.
- Native chart candles were labelled at completion while aggregated candles were labelled at opening. Chart display now consistently uses opening timestamps; fills, playback and ledger timestamps remain completion times. Entry/exit markers map to the containing candle.
- Model labels are visible near the live prices and replay contract selection. Futures explicitly show “Model fair value”.

## Data limitation
The current derivative prices are Black–Scholes/cost-of-carry estimates based on underlying quotes/candles, not observed exchange option premiums or futures OHLC. India VIX/realized volatility is not the individual contract's market-implied volatility. These changes correct internal inconsistencies, not the inherent difference from actual traded derivatives. No exchange contract-price comparison or new provider connection was performed.

## Verification
- Nine affected test files: 97 tests passed, including five new pricing/timestamp regressions, replay orders and worker accounting.
- Authenticated preview: NIFTY history dated 3 November 2026 loaded 375 underlying candles, synthetic=false. Selecting NIFTY 3 Nov 23300 CE from the chain showed ₹314.40 in the chain, selected contract quote and chart last-price label. No page errors.
- Live quote returned both server pricing and provider observation timestamps; futures displayed three model-fair-value rows.
- An unrelated mandatory daily-reward popup blocked the browser check; it was hidden with test-page-only CSS without claiming rewards or changing account data.
- Deployed `fno-paper` and `fno-replay`. Preview build log remained clean; physical Android and actual exchange derivative feed accuracy were not tested.

## Changed files
`AGENTS.md`, `src/AGENTS.md`, `roadmap.md`, `supabase/functions/_shared/options/chain.ts`, `supabase/functions/_shared/options/quote.ts`, `supabase/functions/_shared/replay/historical.ts`, `src/lib/fno/api.ts`, `src/lib/replay/chartData.ts`, `src/pages/FnoMarketPage.tsx`, `src/components/fno/FuturesPanel.tsx`, `src/components/replay/ReplayPanel.tsx`, `src/components/replay/ReplayChart.tsx`, `src/test/fnoPriceConsistency.test.ts`, and this report.
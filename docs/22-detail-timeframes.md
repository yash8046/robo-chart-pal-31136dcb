# Detail timeframes and Portfolio banner — 2026-10-20

## Verified causes
- Stock 3m previously requested Yahoo 5m; 45m requested 15m without aggregation. Multi-hour choices requested unaggregated 1h data. Intraday fallback could silently replace the selected resolution with coarser candles.
- Crypto detail recreated its chart whenever the candle array changed, including every socket tick. History and socket writes lacked generation/order guards during interval switches.
- Crypto header used the live ticker's rolling 24-hour percentage regardless of interval. Stock intraday choices used previous daily close.
- Stock timeframe switches repeated metadata/FX work and waited for a second daily-history request before rendering selected history.
- Portfolio applied horizontal margins to the banner's conditional wrapper. It now uses a permanent padded content container so the measured anchor stays within the same gutters as other content.

## Changes
- Shared persistent `DetailPriceChart` updates series without tearing down the canvas; fits on context changes only.
- Stock 3m uses real 1m data; custom intervals aggregate finer OHLCV and separate stock sessions. Intraday fallback retains source resolution rather than silently displaying daily/coarser candles.
- Crypto 45m/3h aggregate native 15m/1h candles. Selector labels preserve minute/month casing; 5Y has a distinct selection key.
- Crypto history merges sorted unique timestamps, prefers current socket candles, ignores stale interval responses and retains existing transport caching/deduplication.
- Stock switches reuse resolved metadata and cached FX, ignore stale responses, and no longer wait for a redundant daily-history call. Explicit Yahoo symbols start history concurrently with metadata.
- Intraday percentage = `(current price - selected candle open) / selected candle open × 100`. Stock daily remains previous-close based; stock period presets use first period candle open; crypto daily/weekly/monthly intervals use the current corresponding candle open. Market-stat 24-hour values remain explicitly 24-hour statistics.

## Verification
- 131 tests across 24 files passed, including 17 duration/reference tests and two crypto history/socket race tests. Existing banner/native packaging tests passed.
- Browser: real BNBUSDT and RELIANCE.NS public market requests; every requested 1m–12h selection rendered without page errors. The same canvas DOM element survived every selection.
- BNBUSDT first canvas: 1,587ms. Selection waits including a deliberate 150ms observation delay: 224–1,499ms. RELIANCE.NS first canvas: 2,512ms; completed selection waits: 497–1,574ms. Zero stock metadata queries during the 12 switches.
- Baseline BNBUSDT initial history responses arrived around 1,468–1,481ms. This is not a controlled before/after cold-load benchmark; no cold-network speedup is claimed. The proven changes remove repeated metadata work and live canvas destruction.
- Latest preview compilation checked separately. No backend, trading, balance, billing or ad eligibility changes.

## Limitations
- Network latency remains on uncached first history requests. Holidays/missing same-resolution history can still produce no data, not fabricated bars.
- Browser cannot render real native AdMob overlays. Portfolio gutter change requires a rebuilt Android/iOS app and physical-device alignment/load/scroll verification; native alignment is not claimed verified here.
- Authenticated real-device lifecycle, exchange-session rollovers and native rendering still need installed-build checks. No app publication or store deployment performed.
# F&O data and Android refinement

## Delivered
- F&O follows Crypto in phone and desktop navigation.
- Charts' symbol picker offers F&O, mounting the same replay workspace and chart. Existing stock/crypto chart effects are unmounted, not reused as historical prices.
- Scoped theme-aware glass styling, compact phone header, collapsible contract/date selectors, bottom chart tools, lots stepper, and positions sheet that suppresses floating navigation/Bot controls. Native surfaces retain frosted highlights without moving-canvas backdrop blur.
- Trading, speed limits, plan validation and ordinary portfolio accounting are unchanged.

## Data investigation
No source was connected or scraped into production. Code licences do not establish rights to distribute the exchange data they retrieve. Daily bhavcopies cannot be upsampled into authentic minute-level replay.

References evaluated:
- https://github.com/ruchitanmay/nselib — software library; no verified commercial data redistribution grant or complete expired-contract intraday coverage.
- https://github.com/aeron7/nsepython — public-site wrapper; same underlying-data permission and coverage gaps.
- https://github.com/jugaad-py/jugaad-data — historical daily bhavcopies, not intraday contract replay.
- https://www.kaggle.com/datasets/djjain21/nse-bse-and-mcx-f-and-o-historical-data-1-min-and-tick — unverified provenance/licensing lead, not a cleared commercial source.
- https://huggingface.co/datasets/thetrademarkk/india-index-options-1m — contract metadata and redistribution evidence not verified.
- https://www.nseindia.com/static/market-data/nse-data-policy
- https://www.nseindia.com/static/market-data/eod-historical-data-subscription
- https://support.zerodha.com/category/trading-and-markets/general-kite/kite-api/articles/can-i-use-historical-and-live-data-taken-from-kite-connect-api-on-other-platforms

Activation still requires actual contract OHLCV, historical expiry/lot metadata and verified commercial public-app display/replay permission. No paid licence was purchased, no scraper restriction bypassed, and samples remain explicitly synthetic.

## Validation
### Live data follow-up (2026-10-31)
The requested free-library/scraping route was checked again for live NSE F&O display. Public endpoint availability and an open-source wrapper licence do not establish commercial market-data redistribution permission. No free source with verified rights was identified, so no live scraper was connected and historical replay is unchanged.

Additional primary references:
- https://www.nseindia.com/static/nse-terms-of-use
- https://www.nseindia.com/static/market-data/data-subscription-fees
- https://nsearchives.nseindia.com/web/sites/default/files/inline-files/Non_Display_Policy.pdf

### Replay checks
- Replay, trading-charge and plan-limit suites: 22 tests passed.
- Signed-in phone workflow: Futures start, buy, positions readback, close, save, return to recent sessions and restore completed trade.
- Charts picker opens shared F&O workspace; Options candles render; phone settings work.
- 393×852 and 1280×1800: no horizontal overflow; light and pitch-black dark inspected; no browser page errors.
- Physical Android release/performance remains unverified; requires rebuilt app and device.
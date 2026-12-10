// Dedicated MCX commodities screen. Same engine as the F&O page (FnoMarketPage),
// just with the instrument picker filtered to MCX commodities and GOLD as the
// default landing symbol. Live chain, futures, replay, strategy, orders — all
// reuse the existing components; only the symbol universe changes.
//
// the upstream exposes MCX option chains via the commodity_fo mirror, which the
// stocksAdapter already routes to when the symbol's exchange is MCX. That means
// this page needs zero new backend plumbing.

import FnoMarketPage from './FnoMarketPage';

export default function McxPage() {
  return <FnoMarketPage marketFilter="commodity" defaultSymbol="GOLD" pickerLabel="Commodity" />;
}

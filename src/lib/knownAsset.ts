import { US_STOCK_UNIVERSE } from '@/data/usStockUniverse';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { getCachedUsdToInrRate } from '@/lib/exchangeRate';
import { getLastPrice, getLastQuote } from '@/lib/lastPriceCache';
import { getRecentlyViewedStocks } from '@/lib/recentlyViewedStocks';
import { knownListing } from '@/lib/symbolDirectory';
import { isIndianYahooSymbol } from '@/lib/tradePriceSafety';
import { useLiveMarketStore } from '@/stores/liveMarketStore';
import { useTradingStore } from '@/stores/tradingStore';

/**
 * What this device already knows about a stock or coin when its page opens, so the name, the logo, the
 * price of the list and the order buttons are there on the first paint. Nothing here asks the server,
 * and nothing is invented: without a price there is none, and an order never uses the one from here.
 */
export interface KnownStock {
  symbol: string;
  name: string;
  yahooSymbol: string;
  /** The ticker comes from the stock list and is not a guess, so the chart may be asked for at once. */
  sure: boolean;
  exchange: string;
  /** Account rupees, null when no price is known. */
  price: number | null;
  /** Change of the day in percent; belongs to the same moment as the price. */
  changePct: number | null;
}

/** A price older than this says nothing about today and is left out. */
const MAX_PRICE_AGE_MS = 24 * 60 * 60_000;
const LIVE_PRICE_AGE_MS = 15 * 60_000;

const METALS: Record<string, true> = { 'GC=F': true, 'SI=F': true, 'PA=F': true, 'PL=F': true };
const OUNCE_TO_GRAM = 31.1034768;

/** Shares that were renamed or split; the old name is still in watchlists, links and past trades. */
const RENAMED: Record<string, string> = {
  ZOMATO: 'ETERNAL.NS', 'ZOMATO.NS': 'ETERNAL.NS',
  TATAMOTORS: 'TMPV.NS', 'TATAMOTORS.NS': 'TMPV.NS', 'TATAMOTORS.BO': 'TMPV.BO',
};
export const currentTicker = (yahooSymbol: string) => RENAMED[yahooSymbol.toUpperCase()] ?? yahooSymbol;

/** Account rupees for one unit of the price the source sends. */
export function rupeesPerUnit(yahooSymbol: string, usdToInr = getCachedUsdToInrRate()): number {
  if (METALS[yahooSymbol.toUpperCase()]) return usdToInr / OUNCE_TO_GRAM;
  return isIndianYahooSymbol(yahooSymbol) || /^\^(NSE|BSE|CNX)/i.test(yahooSymbol) ? 1 : usdToInr;
}

export function knownStock(routeSymbol: string, region: 'IN' | 'US', linkedAsIndian = false): KnownStock {
  const symbol = decodeURIComponent(routeSymbol).trim().replace(/^M_MFIN(?=\.|$)/i, 'M&MFIN').replace(/^M_M(?=\.|$)/i, 'M&M');
  const upper = symbol.toUpperCase();
  const { watchlist, positions } = useTradingStore.getState();
  const saved = watchlist.find(w => w.symbol === symbol);
  const listed = knownListing(symbol);
  const us = linkedAsIndian ? undefined : US_STOCK_UNIVERSE.find(s => s.symbol === upper);
  const explicit = symbol.includes('.') || symbol.startsWith('^') || METALS[upper] ? symbol : null;
  const ticker = explicit ?? listed?.yahooSymbol ?? saved?.yahooSymbol ?? positions.find(p => p.symbol === symbol)?.yahooSymbol ?? us?.symbol;
  const yahooSymbol = currentTicker(ticker || (region === 'US' && !linkedAsIndian ? symbol : `${symbol}.NS`));
  const recent = getRecentlyViewedStocks().find(s => s.symbol === symbol);
  const name = displayStockSymbol(yahooSymbol, listed?.name || saved?.name || us?.name || recent?.name || symbol);

  const rate = rupeesPerUnit(yahooSymbol);
  const { stockPrices } = useLiveMarketStore.getState();
  const live = [stockPrices[upper], stockPrices[symbol], stockPrices[yahooSymbol]].filter(q => q && Date.now() - q.ts < LIVE_PRICE_AGE_MS).sort((a, b) => b.ts - a.ts)[0];
  let price: number | null = null;
  let changePct: number | null = null;
  if (live) {
    price = live.price * rate;
    changePct = live.changePct;
  } else {
    const quote = getLastQuote(`stock:${symbol}`, MAX_PRICE_AGE_MS);
    // Older entries do not say their currency; for an Indian share it can only be rupees.
    const unit = quote?.currency === 'INR' ? 1 : quote?.currency === 'USD' ? getCachedUsdToInrRate() : rate === 1 ? 1 : null;
    if (quote && unit) { price = quote.price * unit; changePct = quote.change; }
    else price = getLastPrice(`stock:${yahooSymbol}`, MAX_PRICE_AGE_MS);
  }
  return {
    symbol, name, yahooSymbol, sure: !!ticker,
    exchange: /\.NS$|^\^NSE/i.test(yahooSymbol) ? 'NSE' : /\.BO$|^\^BSE/i.test(yahooSymbol) ? 'BSE' : '',
    price, changePct,
  };
}

/** Last price of a coin in dollars, null when none is known. */
export function knownCoinPrice(pair: string): number | null {
  const live = useLiveMarketStore.getState().cryptoPrices[pair.toUpperCase()];
  if (live) return live.price;
  const quote = getLastQuote(`crypto:${pair}`, MAX_PRICE_AGE_MS);
  if (quote?.currency === 'USD') return quote.price;
  return getLastPrice(`crypto:${pair}`, MAX_PRICE_AGE_MS);
}

// Finds stocks and coins that can be added to the ticker tape.
import { US_STOCK_SET } from '@/data/usStockUniverse';
import { getRecentlyViewedStocks, STOCK_CANDIDATES } from '@/lib/recentlyViewedStocks';
import { knownListing, searchListings } from '@/lib/symbolDirectory';
import type { OwnSymbol } from '@/lib/tickerTape';
import { CRYPTO_PAIRS } from '@/stores/cryptoStore';

const MAX_ROWS = 20;
const coin = (p: (typeof CRYPTO_PAIRS)[number]): OwnSymbol => ({ market: 'crypto', symbol: p.symbol, name: p.label });
const stock = (s: { symbol: string; name: string; yahooSymbol: string }): OwnSymbol => ({ market: 'stock', symbol: s.symbol, name: s.name, yahoo: s.yahooSymbol });

/** Stocks and coins that fit the text. A coin whose code was typed in full comes first. */
export function findTickerSymbols(query: string): OwnSymbol[] {
  const q = query.trim().toUpperCase();
  if (!q) return [];
  const coins = CRYPTO_PAIRS.filter(p => p.baseAsset.startsWith(q) || p.symbol === q);
  // Indices and metals have their own switches.
  const stocks = searchListings(q, MAX_ROWS).filter(s => !/[=^]/.test(s.yahooSymbol)).map(stock);
  const exact = coins.filter(p => p.baseAsset === q);
  return [...exact.map(coin), ...stocks, ...coins.filter(p => !exact.includes(p)).map(coin)].slice(0, MAX_ROWS);
}

/** Before anything is typed: the watchlist, what was looked at last, well-known stocks of the user's market, and the largest coins. */
export function suggestTickerSymbols(watchlist: readonly { symbol: string }[], region: 'IN' | 'US'): OwnSymbol[] {
  const popular = STOCK_CANDIDATES.filter(s => US_STOCK_SET.has(s.symbol) === (region === 'US')).slice(0, 10);
  const symbols = [...watchlist, ...getRecentlyViewedStocks(), ...popular].map(s => s.symbol);
  const stocks = [...new Set(symbols)].flatMap(symbol => {
    const listed = knownListing(symbol);
    return listed && !/[=^]/.test(listed.yahooSymbol) ? [stock({ symbol, name: listed.name ?? symbol, yahooSymbol: listed.yahooSymbol })] : [];
  });
  return [...stocks.slice(0, 10), ...CRYPTO_PAIRS.slice(0, 3).map(coin)];
}

export const marketName = (s: OwnSymbol) => (s.market === 'crypto' ? 'Crypto' : /\.NS$/i.test(s.yahoo ?? '') ? 'NSE' : /\.BO$/i.test(s.yahoo ?? '') ? 'BSE' : 'US');

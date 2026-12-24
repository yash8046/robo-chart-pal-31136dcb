import { useEffect, useState } from 'react';
import { getSymbolDirectory } from '@/lib/symbolDirectory';

/** 'US' or 'IN' for a listed stock, null when the app does not know the symbol. */
export function stockMarket(symbol: string, directory: Record<string, string>): 'IN' | 'US' | null {
  const yahoo = symbol.startsWith('^') ? symbol : directory[symbol.toUpperCase()];
  if (!yahoo) return null;
  if (/\.(NS|BO)$/i.test(yahoo) || /^\^(NSE|BSE|CNX)/i.test(yahoo)) return 'IN';
  return 'US';
}

/**
 * Markets a user has traded in, for achievements. Uses the stock list rather than the
 * look of the ticker: TCS or ITC are as short as a US symbol. The database applies the
 * same rule in claim_achievement_verified. Nothing counts until the list has loaded.
 */
export function countTradeMarkets(trades: { symbol: string }[], cryptoTrades: number, directory: Record<string, string> | null) {
  const markets = directory ? trades.map((t) => stockMarket(t.symbol, directory)) : [];
  const usMarketTrades = markets.filter((m) => m === 'US').length;
  return {
    usMarketTrades,
    marketsTraded: Number(markets.includes('IN')) + Number(usMarketTrades > 0) + Number(cryptoTrades > 0),
  };
}

export function useSymbolDirectory(): Record<string, string> | null {
  const [directory, setDirectory] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    let active = true;
    getSymbolDirectory().then((d) => { if (active) setDirectory(d); }).catch(() => {});
    return () => { active = false; };
  }, []);
  return directory;
}

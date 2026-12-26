// What the ticker tape shows, in order: symbols of your own, indices and metals, then the watchlist.
import { useEffect, useMemo } from 'react';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { lastQuote, rememberQuotes, useIndexQuotes, type TickerQuote } from '@/hooks/useIndexQuotes';
import { useLiveCryptoPrices, useLiveStockPrices } from '@/hooks/useLivePrice';
import { useSubscription } from '@/hooks/useSubscription';
import { formatPrice, getActiveCurrency, getCachedUsdToInrRate, getUsdToInrRate } from '@/lib/exchangeRate';
import { ownKey, ownLabel, ownSymbolsAllowed, tickerIndices, type OwnSymbol, type TickerPrefs } from '@/lib/tickerTape';
import { isIndianYahooSymbol } from '@/lib/tradePriceSafety';
import { useTradingStore } from '@/stores/tradingStore';

export interface TickerItem {
  key: string;
  name: string;
  /** Null while no price is known. */
  price: number | null;
  changePct: number | null;
  format: (price: number) => string;
  to: string;
}

const OUNCE_TO_GRAM = 31.1034768;
/** The strip is on screen all the time, so its stocks are asked for less often than an open chart. */
const OWN_REFRESH_MS = 5_000;

const inRupees = (yahoo = '') => isIndianYahooSymbol(yahoo) || /^\^(NSE|BSE|CNX)/.test(yahoo);
const points = (locale: string) => (n: number) => n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** In the currency of the account. Below one it needs more than two decimals: 0.07 says little about 0.0712. */
export const tickerPrice = (source: 'INR' | 'USD') => (n: number) => {
  const rate = getCachedUsdToInrRate();
  const shown = source === getActiveCurrency() ? n : source === 'USD' ? n * rate : n / rate;
  return formatPrice(n, source, { decimals: shown >= 1 ? 2 : Math.min(8, 2 - Math.floor(Math.log10(shown))) });
};

/** Your own symbols with their latest price. */
export function useOwnTickerItems(own: readonly OwnSymbol[]): TickerItem[] {
  const stocks = useLiveStockPrices(own.filter(o => o.market === 'stock').map(o => ({
    key: o.symbol,
    meta: { yahooSymbol: o.yahoo, region: inRupees(o.yahoo) ? 'IN' as const : 'US' as const, symbolIsYahoo: /[.^=]/.test(o.yahoo ?? ''), refreshMs: OWN_REFRESH_MS },
  })));
  const coins = useLiveCryptoPrices(own.filter(o => o.market === 'crypto').map(o => o.symbol));
  useEffect(() => {
    const next: Record<string, TickerQuote> = {};
    for (const o of own) {
      const q = o.market === 'stock' ? stocks[o.symbol] : coins[o.symbol.toUpperCase()];
      if (q) next[ownKey(o)] = { price: q.price, changePct: q.changePct };
    }
    if (Object.keys(next).length) rememberQuotes(next);
  }, [own, stocks, coins]);
  return own.map(o => {
    const quote = (o.market === 'stock' ? stocks[o.symbol] : coins[o.symbol.toUpperCase()]) ?? lastQuote(ownKey(o));
    return {
      key: ownKey(o), name: ownLabel(o), price: quote?.price ?? null, changePct: quote?.changePct ?? null,
      format: tickerPrice(o.market === 'stock' && inRupees(o.yahoo) ? 'INR' : 'USD'),
      to: `/${o.market === 'stock' ? 'stock' : 'crypto'}/${encodeURIComponent(o.symbol)}`,
    };
  });
}

export function useTickerItems(region: 'IN' | 'US', prefs: TickerPrefs): { items: TickerItem[]; loading: boolean } {
  useActiveCurrency(); // prices are written in the currency of the account
  useEffect(() => { void getUsdToInrRate(); }, []);
  const { plan } = useSubscription();
  const own = useOwnTickerItems(useMemo(() => (ownSymbolsAllowed(plan) ? prefs.own : []), [plan, prefs.own]));

  const indices = useMemo(() => tickerIndices(region).filter(i => prefs.indices.includes(i.symbol)), [region, prefs.indices]);
  const { quotes, answered } = useIndexQuotes(useMemo(() => indices.map(i => i.symbol), [indices]));
  const indexItems = indices.map((i): TickerItem => {
    const quote = quotes[i.symbol];
    // The source quotes metals per ounce in dollars. India reads them per gram in rupees.
    const metal = i.group === 'metal';
    return {
      key: i.symbol, name: metal ? `${i.name} ${region === 'IN' ? '/g' : '/oz'}` : i.name,
      price: quote?.price ?? null, changePct: quote?.changePct ?? null,
      format: !metal ? points(region === 'IN' ? 'en-IN' : 'en-US')
        : region === 'IN' ? n => `₹${points('en-IN')((n * getCachedUsdToInrRate()) / OUNCE_TO_GRAM)}` : n => `$${points('en-US')(n)}`,
      to: `/stock/${encodeURIComponent(i.symbol)}`,
    };
  });

  const watchlist = useTradingStore(s => s.watchlist);
  const items = [...own, ...indexItems];
  if (prefs.includeWatchlist) {
    const shown = new Set(items.map(i => i.key));
    for (const w of watchlist) {
      if (!(w.price > 0) || shown.has(w.symbol) || shown.has(`stock:${w.symbol}`)) continue;
      items.push({ key: `watch:${w.symbol}`, name: w.symbol, price: w.price, changePct: w.changePercent ?? null, format: tickerPrice(inRupees(w.yahooSymbol) ? 'INR' : 'USD'), to: `/stock/${encodeURIComponent(w.symbol)}` });
    }
  }
  return { items, loading: indices.length > 0 && !answered && items.every(i => i.price === null) };
}

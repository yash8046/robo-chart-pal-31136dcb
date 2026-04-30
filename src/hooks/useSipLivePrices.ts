import { useEffect, useState } from 'react';
import { useSipHoldings, type SipHolding } from '@/hooks/useSipData';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { getUsdToInrRate } from '@/lib/exchangeRate';
import { supabase } from '@/integrations/supabase/client';

export interface SipHoldingEnriched extends SipHolding {
  currentPrice: number;
  currentValue: number;
  pnl: number;
  pnlPct: number;
}

async function resolveYahooSymbol(symbol: string): Promise<string> {
  if (symbol.includes('.') || symbol.startsWith('^')) return symbol;
  const { data } = await supabase
    .from('watchlist_stocks')
    .select('yahoo_symbol')
    .eq('symbol', symbol)
    .maybeSingle();
  return data?.yahoo_symbol || `${symbol}.NS`;
}

async function fetchPrice(symbol: string, assetType: string): Promise<number> {
  try {
    if (assetType === 'crypto') {
      const pair = symbol.endsWith('USDT') ? symbol : `${symbol}USDT`;
      const r = await fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${pair}`);
      if (r.ok) {
        const d = await r.json();
        const usdPrice = Number(d.price) || 0;
        const usdToInr = await getUsdToInrRate();
        return usdPrice * usdToInr;
      }
    } else {
      const yahooSymbol = await resolveYahooSymbol(symbol);
      const data = await fetchYahooFinanceData(yahooSymbol, '1D', false, undefined, true, yahooSymbol !== symbol);
      const live = data.regularMarketPrice
        || (data.candles?.length ? data.candles[data.candles.length - 1].close : 0);
      return Number(live) || 0;
    }
  } catch (e) {
    console.warn(`SIP price fetch failed for ${symbol}`, e);
  }
  return 0;
}

/**
 * Returns SIP holdings enriched with live current price, value and P&L.
 * Refreshes every 60s. Falls back to avg_price (zero P&L) until live price loads.
 */
export function useSipHoldingsLive() {
  const { data: holdings, isLoading } = useSipHoldings();
  const [prices, setPrices] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!holdings?.length) return;
    let cancelled = false;

    const refresh = async () => {
      const entries = await Promise.all(
        holdings.map(async (h) => {
          const p = await fetchPrice(h.symbol, h.asset_type);
          return [`${h.asset_type}:${h.symbol}`, p] as const;
        })
      );
      if (cancelled) return;
      setPrices((prev) => {
        const next = { ...prev };
        for (const [sym, p] of entries) if (p > 0) next[sym] = p;
        return next;
      });
    };

    refresh();
    const id = setInterval(refresh, 60_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [holdings?.map((h) => h.symbol).join(',')]);

  const enriched: SipHoldingEnriched[] = (holdings || []).map((h) => {
    const currentPrice = prices[`${h.asset_type}:${h.symbol}`] || h.avg_price;
    const currentValue = currentPrice * h.total_qty;
    const pnl = currentValue - h.total_invested;
    const pnlPct = h.total_invested > 0 ? (pnl / h.total_invested) * 100 : 0;
    return { ...h, currentPrice, currentValue, pnl, pnlPct };
  });

  const totals = enriched.reduce(
    (acc, h) => {
      acc.invested += h.total_invested;
      acc.currentValue += h.currentValue;
      acc.pnl += h.pnl;
      return acc;
    },
    { invested: 0, currentValue: 0, pnl: 0 }
  );

  return { holdings: enriched, totals, isLoading };
}

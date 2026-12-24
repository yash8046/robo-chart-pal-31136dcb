import { BINANCE_REST } from '@/lib/binanceApi';
import { useEffect, useMemo, useState } from 'react';
import { useLiveCryptoPrices } from '@/hooks/useLivePrice';
import { useLiveMarketStore } from '@/stores/liveMarketStore';
import { useSipHoldings, type SipHolding } from '@/hooks/useSipData';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { getUsdToInrRate } from '@/lib/exchangeRate';
import { supabase } from '@/integrations/supabase/client';
import { lookupYahooSymbol } from '@/lib/symbolDirectory';
import { useAuth } from '@/contexts/AuthContext';
import { useQuery } from '@tanstack/react-query';
import { estimateExitCharges, type ChargeMarket } from '@/lib/tradingCharges';

export interface SipHoldingEnriched extends SipHolding {
  currentPrice: number;
  currentValue: number;
  /** Total charges paid for this holding (sum of SIP execution fees). */
  totalCharges: number;
  /** Net invested = gross invested − fees paid. */
  netInvested: number;
  /** Unrealized P&L after fees + estimated exit charge. */
  pnl: number;
  pnlPct: number;
  /** Raw (pre-fee) P&L for reference. */
  grossPnl: number;
}

async function resolveYahooSymbol(symbol: string): Promise<string> {
  if (symbol.includes('.') || symbol.startsWith('^')) return symbol;
  // Cached symbol directory — avoids one DB query per SIP holding per refresh.
  const resolved = await lookupYahooSymbol(symbol);
  return resolved || `${symbol}.NS`;
}

async function fetchPrice(symbol: string, assetType: string): Promise<number> {
  try {
    if (assetType === 'crypto') {
      const pair = symbol.endsWith('USDT') ? symbol : `${symbol}USDT`;
      const r = await fetch(`${BINANCE_REST}/ticker/price?symbol=${pair}`);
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
      let price = Number(live) || 0;
      // US stocks return prices in USD — convert to INR so holdings math (which
      // stores avg_price/total_invested in INR) doesn't collapse to a tiny number.
      const isIndian = /\.(NS|BO|NSE|BSE)$/i.test(yahooSymbol);
      if (price > 0 && !isIndian) {
        const usdToInr = await getUsdToInrRate();
        price = price * usdToInr;
      }
      return price;
    }
  } catch (e) {
    console.warn(`SIP price fetch failed for ${symbol}`, e);
  }
  return 0;
}

/** Aggregate SIP fees per (asset_type, symbol) from sip_transactions metadata. */
function useSipChargesByHolding() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['sip-charges-by-holding', user?.id],
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('sip_transactions')
        .select('symbol, metadata, status')
        .eq('status', 'success');
      if (error) throw error;
      const agg: Record<string, number> = {};
      for (const row of (data || []) as any[]) {
        const m = (row.metadata && typeof row.metadata === 'object') ? row.metadata : {};
        const at = (m.asset_type === 'crypto' ? 'crypto' : 'stock');
        const key = `${at}:${row.symbol}`;
        agg[key] = (agg[key] || 0) + (Number(m.charges) || 0);
      }
      return agg;
    },
  });
}

function chargeMarketFor(h: SipHolding): ChargeMarket {
  if (h.asset_type === 'crypto') return 'crypto';
  // SIP infra currently runs Indian stocks; US SIPs would be tagged via strategy
  // upstream. Default to in_stock for exit-fee estimation.
  return 'in_stock';
}

/**
 * Returns SIP holdings enriched with live current price, value and a
 * fee-aware unrealized P&L. Refreshes every 60s. Falls back to avg_price
 * (zero P&L) until live price loads.
 */
export function useSipHoldingsLive() {
  const { data: holdings, isLoading } = useSipHoldings();
  const { data: chargesMap } = useSipChargesByHolding();
  const [prices, setPrices] = useState<Record<string, number>>({});

  // Crypto SIP holdings read from the SHARED live feed (the single Binance
  // socket the rest of the app already uses) instead of one extra REST request
  // per holding every 20s. Same INR conversion as fetchPrice() below.
  const cryptoPairs = useMemo(() => {
    const list = (holdings || [])
      .filter((h) => h.asset_type === 'crypto')
      .map((h) => (h.symbol.endsWith('USDT') ? h.symbol : `${h.symbol}USDT`));
    return Array.from(new Set(list));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [(holdings || []).filter((h) => h.asset_type === 'crypto').map((h) => h.symbol).join(',')]);
  const liveCrypto = useLiveCryptoPrices(cryptoPairs);

  useEffect(() => {
    const cryptoHoldings = (holdings || []).filter((h) => h.asset_type === 'crypto');
    if (cryptoHoldings.length === 0) return;
    let cancelled = false;
    (async () => {
      const usdToInr = await getUsdToInrRate();
      if (cancelled) return;
      setPrices((prev) => {
        const next = { ...prev };
        let mutated = false;
        for (const h of cryptoHoldings) {
          const pair = h.symbol.endsWith('USDT') ? h.symbol : `${h.symbol}USDT`;
          const quote = liveCrypto[pair.toUpperCase()];
          if (quote && quote.price > 0) {
            const inr = quote.price * usdToInr;
            const key = `crypto:${h.symbol}`;
            if (next[key] !== inr) { next[key] = inr; mutated = true; }
          }
        }
        return mutated ? next : prev;
      });
    })();
    return () => { cancelled = true; };
  }, [holdings, liveCrypto]);

  useEffect(() => {
    if (!holdings?.length) return;
    let cancelled = false;

    const refresh = async () => {
      // Skip anything the shared feed already covers with a fresh quote; only
      // fall back to a direct fetch when it does not.
      const sharedQuotes = useLiveMarketStore.getState().cryptoPrices;
      const pending = holdings.filter((h) => {
        if (h.asset_type !== 'crypto') return true;
        const pair = h.symbol.endsWith('USDT') ? h.symbol : `${h.symbol}USDT`;
        const q = sharedQuotes[pair.toUpperCase()];
        return !q || !(q.price > 0) || Date.now() - q.ts > 60_000;
      });
      if (pending.length === 0) return;
      const entries = await Promise.all(
        pending.map(async (h) => {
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
    const id = setInterval(refresh, 20_000);
    const onVis = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onVis);
    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', onVis);
    };
  }, [holdings?.map((h) => h.symbol).join(',')]);

  const enriched: SipHoldingEnriched[] = (holdings || []).map((h) => {
    const key = `${h.asset_type}:${h.symbol}`;
    const currentPrice = prices[key] || h.avg_price;
    const currentValue = currentPrice * h.total_qty;
    const totalCharges = (chargesMap?.[key]) || 0;
    const netInvested = Math.max(0, h.total_invested - totalCharges);
    const exitFee = estimateExitCharges(chargeMarketFor(h), currentValue);
    const grossPnl = currentValue - h.total_invested;
    const pnl = currentValue - netInvested - exitFee - totalCharges;
    // pnl above = currentValue - (netInvested + totalCharges) - exitFee
    //          = currentValue - gross_invested - exitFee  ← realistic post-fee number
    const pnlPct = h.total_invested > 0 ? (pnl / h.total_invested) * 100 : 0;
    return { ...h, currentPrice, currentValue, totalCharges, netInvested, pnl, pnlPct, grossPnl };
  });

  const totals = enriched.reduce(
    (acc, h) => {
      acc.invested += h.total_invested;
      acc.netInvested += h.netInvested;
      acc.currentValue += h.currentValue;
      acc.pnl += h.pnl;
      acc.charges += h.totalCharges;
      return acc;
    },
    { invested: 0, netInvested: 0, currentValue: 0, pnl: 0, charges: 0 }
  );

  return { holdings: enriched, totals, isLoading };
}

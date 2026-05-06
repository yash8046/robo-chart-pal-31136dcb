/**
 * Hook to auto-refresh all stock & crypto position prices on mount.
 * Uses a 5-minute in-memory staleness window so reopening a page
 * within 5 min is instant; after that it re-fetches live prices.
 *
 * Pass { stocks: true, crypto: true } to control which markets refresh.
 * Defaults to both.
 */
import { useEffect, useRef } from 'react';
import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore } from '@/stores/cryptoStore';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { fetchAllTickers } from '@/lib/binanceApi';
import { supabase } from '@/integrations/supabase/client';

const CACHE_TTL = 5 * 60 * 1000; // 5 minutes
let lastStockRefresh = 0;
let lastCryptoRefresh = 0;

interface RefreshOptions {
  stocks?: boolean;
  crypto?: boolean;
}

export function usePositionPriceRefresh(options?: RefreshOptions) {
  const refreshStocks = options?.stocks ?? true;
  const refreshCrypto = options?.crypto ?? true;

  const stockPositions = useTradingStore((s) => s.positions);
  const updateStockPrice = useTradingStore((s) => s.updatePrice);
  const cryptoPositions = useCryptoStore((s) => s.positions);
  const updateCryptoPrice = useCryptoStore((s) => s.updatePositionPrice);
  const usdToInr = useCryptoStore((s) => s.usdToInr);
  const running = useRef(false);

  // Stock price refresh
  useEffect(() => {
    if (!refreshStocks) return;
    if (stockPositions.length === 0 || running.current) return;
    if (Date.now() - lastStockRefresh < CACHE_TTL) return;

    let active = true;
    running.current = true;

    (async () => {
      await Promise.allSettled(
        stockPositions.map(async (pos) => {
          try {
            const sym = pos.yahooSymbol || pos.symbol;
            const data = await fetchYahooFinanceData(sym, '1D', false, undefined, true, !!pos.yahooSymbol);
            if (!active) return;
            const price = data.regularMarketPrice || data.candles?.at(-1)?.close;
            if (price && price > 0) {
              updateStockPrice(pos.symbol, price, data.previousClose || pos.entryPrice);
              const normalized = useTradingStore.getState().positions.find((p) => p.id === pos.id);
              const finalPrice = normalized?.currentPrice ?? price;
              supabase.from('paper_positions').update({ current_price: finalPrice }).eq('id', pos.id).then(() => {});
            }
          } catch {}
        })
      );
      if (active) lastStockRefresh = Date.now();
      running.current = false;
    })();

    return () => { active = false; };
  }, [refreshStocks, stockPositions.map((p) => `${p.id}:${p.yahooSymbol || ''}`).join(',')]);

  // Crypto price refresh
  useEffect(() => {
    if (!refreshCrypto) return;
    if (cryptoPositions.length === 0) return;
    if (Date.now() - lastCryptoRefresh < CACHE_TTL) return;

    let active = true;

    (async () => {
      try {
        const symbols = Array.from(new Set(cryptoPositions.map((p) => p.pair)));
        const tickers = await fetchAllTickers(symbols);
        if (!active) return;

        await Promise.allSettled(
          symbols.map(async (symbol) => {
            const lastUsd = Number(tickers.get(symbol)?.lastPrice);
            if (!Number.isFinite(lastUsd) || lastUsd <= 0) return;
            updateCryptoPrice(symbol, lastUsd);
            const priceInr = lastUsd * usdToInr;
            const matching = useCryptoStore.getState().positions.filter((p) => p.pair === symbol);
            await Promise.allSettled(
              matching.map((p) =>
                supabase.from('paper_positions').update({ current_price: priceInr }).eq('id', p.id)
              )
            );
          })
        );
        if (active) lastCryptoRefresh = Date.now();
      } catch {}
    })();

    return () => { active = false; };
  }, [refreshCrypto, cryptoPositions.map((p) => `${p.id}:${p.pair}`).join(','), usdToInr]);
}

/** Force-clear the refresh cache so the next mount always fetches */
export function invalidatePositionPriceCache() {
  lastStockRefresh = 0;
  lastCryptoRefresh = 0;
}

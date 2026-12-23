/**
 * Auto-refresh portfolio prices on mount with ZS-parity source routing.
 *
 * Stocks: a single batched call to `fetchPrices` (lib/priceSource.ts), which
 * sends Indian tickers to the Groww `market-data action: 'quotes'` endpoint
 * first and only falls back to Yahoo Finance for the handful that come back
 * empty (plus any US equities, which Groww doesn't cover). Every resolved
 * price carries a `source` tag that the store persists on the position so
 * the portfolio UI can render a "Groww" / "Yahoo" / "—" provenance badge
 * next to the number.
 *
 * Crypto: Binance (the same endpoint the user's existing crypto store uses).
 * Groww doesn't quote crypto at all, so there's no routing choice to make.
 *
 * 5-minute in-memory staleness window — a tab switch within that window
 * uses the last refresh instead of re-fetching.
 */
import { useEffect, useRef } from 'react';
import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore } from '@/stores/cryptoStore';
import { fetchAllTickers } from '@/lib/binanceApi';
import { fetchPrices, type PricedSymbol } from '@/lib/priceSource';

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

  // Stock price refresh — Groww-first batch, Yahoo fallback per-symbol.
  useEffect(() => {
    if (!refreshStocks) return;
    if (stockPositions.length === 0 || running.current) return;
    if (Date.now() - lastStockRefresh < CACHE_TTL) return;

    let active = true;
    running.current = true;

    (async () => {
      // One batch call instead of one request per position. fetchPrices
      // partitions by routing internally: Indian tickers → Groww batched
      // `market-data action: 'quotes'`; Groww misses + US tickers → Yahoo.
      const targets: PricedSymbol[] = stockPositions.map(pos => ({
        symbol: pos.symbol,
        yahooSymbol: pos.yahooSymbol,
        // Infer exchange from the Yahoo suffix: `.BO` → BSE, else NSE.
        // Future: thread a real exchange field through the schema.
        exchange: pos.yahooSymbol?.endsWith('.BO') ? 'BSE' : 'NSE',
      }));

      try {
        const results = await fetchPrices(targets);
        if (!active) return;
        for (const pos of stockPositions) {
          const r = results.get(pos.symbol.toUpperCase());
          if (!r || r.price == null) continue;
          const prev = r.prevClose ?? pos.entryPrice;
          // Display-only: stored prices (paper-trade ledger) are refreshed
          // server-side. We only update the local display + source badge.
          updateStockPrice(pos.symbol, r.price, prev, r.source);
        }
      } catch {
        /* non-fatal: the badge stays whatever it was */
      }
      if (active) lastStockRefresh = Date.now();
      running.current = false;
    })();

    return () => { active = false; };
  }, [refreshStocks, stockPositions.map((p) => `${p.id}:${p.yahooSymbol || ''}`).join(',')]);

  // Crypto price refresh — Binance. Groww doesn't quote crypto, so there's
  // no routing choice to make here. Yahoo would be a poor fit (slower,
  // sparser coverage of altcoins).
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
            // Display-only: stored position prices are refreshed server-side.
            updateCryptoPrice(symbol, lastUsd);
          })
        );
        if (active) lastCryptoRefresh = Date.now();
      } catch {}
    })();

    return () => { active = false; };
  }, [refreshCrypto, cryptoPositions.map((p) => `${p.id}:${p.pair}`).join(','), usdToInr]);
}

/** Force-clear the refresh cache so the next mount always fetches. */
export function invalidatePositionPriceCache() {
  lastStockRefresh = 0;
  lastCryptoRefresh = 0;
}

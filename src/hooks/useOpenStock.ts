import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { trackStockView } from '@/lib/recentlyViewedStocks';
import { trackStockDetailOpenForAd } from '@/lib/adService';

export interface OpenStockInput {
  /** Display symbol used in the route (RELIANCE, AAPL) — never the Yahoo suffix form. */
  symbol: string;
  name?: string;
  price?: number;
  changePercent?: number;
  volume?: number;
  sector?: string;
}

/**
 * THE single stock-opening flow.
 *
 * Every entry point that navigates to a stock detail page (Discover More,
 * Similar Stocks, watchlists, explore rails, positions…) must go through this
 * so that behaviour is identical everywhere:
 *   1. Recently Viewed is updated/deduplicated BEFORE navigation.
 *   2. The configured stock-open ad logic runs (decision engine decides).
 *   3. Navigation happens.
 */
export function openStock(
  input: OpenStockInput,
  navigate: (path: string, opts?: any) => void,
  navOptions?: any,
) {
  const symbol = (input.symbol || '').trim();
  if (!symbol) return;

  // 1) Recently Viewed first — dedupes by symbol and bumps timestamp/viewCount.
  try {
    trackStockView({
      symbol,
      name: input.name,
      price: input.price,
      changePercent: input.changePercent,
      volume: input.volume,
      sector: input.sector,
    });
  } catch {}

  // 2) Configured ad logic (probability / cooldown / admin flags all inside).
  try { trackStockDetailOpenForAd(symbol); } catch {}

  // 3) Navigate.
  navigate(`/stock/${encodeURIComponent(symbol)}`, navOptions);
}

/** Hook form for components. */
export function useOpenStock() {
  const navigate = useNavigate();
  return useCallback(
    (input: OpenStockInput | string, navOptions?: any) => {
      const payload = typeof input === 'string' ? { symbol: input } : input;
      openStock(payload, navigate, navOptions);
    },
    [navigate],
  );
}

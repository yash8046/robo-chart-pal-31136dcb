import { formatINR, formatMoneyINR, formatCompactINR as formatCompact } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import StockLogo from '@/components/StockLogo';
import { usePersonalization } from '@/hooks/usePersonalization';
import { type RecentlyViewedStock } from '@/lib/recentlyViewedStocks';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { useFeatureEnabled } from '@/lib/featureFlags';
import { supabase } from '@/integrations/supabase/client';
import { getSymbolDirectory } from '@/lib/symbolDirectory';

const INDIAN_INDICES = new Set(['^NSEI', '^BSESN', '^NSEBANK']);
const isIndianYahoo = (y?: string) => !!y && (y.endsWith('.NS') || y.endsWith('.BO') || INDIAN_INDICES.has(y));

let symbolRegionCache: Record<string, 'IN' | 'US'> | null = null;
async function loadSymbolRegions(): Promise<Record<string, 'IN' | 'US'>> {
  if (symbolRegionCache) return symbolRegionCache;
  // Reuses the shared cached symbol directory (localStorage, 24h) instead of
  // re-reading the full stock master list.
  const dir = await getSymbolDirectory();
  const map: Record<string, 'IN' | 'US'> = {};
  Object.entries(dir).forEach(([symbol, yahoo]) => { map[symbol] = isIndianYahoo(String(yahoo)) ? 'IN' : 'US'; });
  symbolRegionCache = map;
  return map;
}

const formatPrice = (price: number) => price > 0 ? formatMoneyINR(price, { decimals: 2 }) : '—';

export function RecentlyViewedItem({ stock, onClick }: { stock: RecentlyViewedStock; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-[88px] w-[82px] flex-shrink-0 rounded-xl bg-card p-2 text-center transition-transform duration-100 active:scale-95"
    >
      <div className="mx-auto mb-1 flex justify-center">
        <StockLogo symbol={stock.symbol} name={stock.name} size="sm" />
      </div>
      <p className="truncate text-[11px] font-semibold text-foreground">{displayStockSymbol(stock.symbol)}</p>
      <p className="truncate text-[10px] font-semibold text-foreground">{formatPrice(stock.price)}</p>
      <p className={`truncate text-[10px] font-medium ${stock.changePercent >= 0 ? 'text-gain' : 'text-loss'}`}>
        {stock.changePercent >= 0 ? '+' : ''}{stock.changePercent.toFixed(2)}%
      </p>
    </button>
  );
}

export default function RecentlyViewedStocks() {
  const navigate = useNavigate();
  const { recentlyViewed } = usePersonalization();
  const usMarketEnabled = useFeatureEnabled('us_market_enabled');
  const inMarketEnabled = useFeatureEnabled('india_market_enabled', true);
  const [regions, setRegions] = useState<Record<string, 'IN' | 'US'>>(symbolRegionCache || {});
  useEffect(() => {
    if (usMarketEnabled && inMarketEnabled) return;
    let active = true;
    loadSymbolRegions().then((m) => { if (active) setRegions(m); }).catch(() => {});
    return () => { active = false; };
  }, [usMarketEnabled, inMarketEnabled]);
  const visibleItems = recentlyViewed
    .filter((stock) => {
      const region = regions[stock.symbol.toUpperCase()];
      if (region === 'US') return usMarketEnabled;
      if (region === 'IN') return inMarketEnabled;
      // Unknown region — default to IN behavior
      return inMarketEnabled;
    })
    .slice(0, 6);

  if (visibleItems.length === 0) return null;

  const openStock = (symbol: string) => navigate(`/stock/${symbol}`);

  return (
    <section className="space-y-2">
      <div className="px-1">
        <h2 className="text-[13px] font-medium text-foreground">Recently Viewed</h2>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin">
        {visibleItems.map((stock) => <RecentlyViewedItem key={stock.symbol} stock={stock} onClick={() => openStock(stock.symbol)} />)}
      </div>
    </section>
  );
}

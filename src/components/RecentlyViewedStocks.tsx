import { formatMoneyINR, formatPrice as formatLivePrice } from '@/lib/exchangeRate';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import StockLogo from '@/components/StockLogo';
import { usePersonalization } from '@/hooks/usePersonalization';
import { type RecentlyViewedStock } from '@/lib/recentlyViewedStocks';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { useFeatureEnabled } from '@/lib/featureFlags';
import { getSymbolDirectory } from '@/lib/symbolDirectory';
import { useLiveStockPrices } from '@/hooks/useLivePrice';
import { US_STOCK_SET } from '@/data/usStockUniverse';
import type { LiveQuote } from '@/stores/liveMarketStore';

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

const isUsStock = (symbol: string) => US_STOCK_SET.has(symbol.toUpperCase());
const formatPrice = (price: number) => price > 0 ? formatMoneyINR(price, { decimals: 2 }) : '—';

// The saved price is the one from the last visit; it only fills the moment until the live one arrives.
export function RecentlyViewedItem({ stock, live, onClick }: { stock: RecentlyViewedStock; live?: LiveQuote; onClick: () => void }) {
  const fresh = live && live.price > 0 ? live : null;
  const changePercent = fresh?.changePct ?? stock.changePercent;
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
      <p className="truncate text-[10px] font-semibold text-foreground">{fresh ? formatLivePrice(fresh.price, isUsStock(stock.symbol) ? 'USD' : 'INR', { decimals: 2 }) : formatPrice(stock.price)}</p>
      {fresh || stock.price > 0 ? (
        <p className={`truncate text-[10px] font-medium ${changePercent >= 0 ? 'text-gain' : 'text-loss'}`}>
          {changePercent >= 0 ? '+' : ''}{changePercent.toFixed(2)}%
        </p>
      ) : <p className="text-[10px] font-medium text-muted-foreground">—</p>}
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
  const live = useLiveStockPrices(visibleItems.map(({ symbol }) => ({
    key: symbol.toUpperCase(),
    meta: isUsStock(symbol) ? { yahooSymbol: symbol, region: 'US' as const } : { yahooSymbol: `${symbol}.NS`, region: 'IN' as const },
  })));

  if (visibleItems.length === 0) return null;

  const openStock = (symbol: string) => navigate(`/stock/${symbol}`);

  return (
    <section className="space-y-2">
      <div className="px-1">
        <h2 className="text-[13px] font-medium text-foreground">Recently Viewed</h2>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin">
        {visibleItems.map((stock) => <RecentlyViewedItem key={stock.symbol} stock={stock} live={live[stock.symbol.toUpperCase()]} onClick={() => openStock(stock.symbol)} />)}
      </div>
    </section>
  );
}

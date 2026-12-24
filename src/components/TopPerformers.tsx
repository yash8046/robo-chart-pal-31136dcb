import { useTradingStore } from '@/stores/tradingStore';
import { useShallow } from 'zustand/react/shallow';
import { TrendingUp, TrendingDown } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { StockCard, type StockGridItem } from '@/components/StockGridSection';
import BannerAdSlot from '@/components/ads/BannerAdSlot';

export default function TopPerformers() {
  const { watchlist } = useTradingStore(useShallow((s) => ({ watchlist: s.watchlist })));
  const navigate = useNavigate();
  useActiveCurrency();

  const withPrices = watchlist.filter(w => w.price > 0 && w.type !== 'crypto');
  if (withPrices.length === 0) return null;

  const sorted = [...withPrices].sort((a, b) => b.changePercent - a.changePercent);
  const gainers = sorted.filter(s => s.changePercent > 0).slice(0, 4);
  const losers = [...sorted].reverse().filter(s => s.changePercent < 0).slice(0, 4);

  if (gainers.length === 0 && losers.length === 0) return null;

  // The stored price is in the stock's OWN currency (US tickers are quoted in
  // USD). Tagging everything as '₹' showed US prices with a rupee sign and no
  // conversion. StockCard converts the source currency into the account's
  // active display currency, so only the source must be correct here.
  // Indian indices (^NSEI, ^BSESN, ^NSEBANK) are quoted in INR but carry no
  // .NS/.BO suffix — treat them as Indian so they are never converted as USD.
  const INDIAN_INDICES = ['^NSEI', '^BSESN', '^NSEBANK'];
  const isIndian = (y?: string) =>
    !!y && (y.endsWith('.NS') || y.endsWith('.BO') || INDIAN_INDICES.includes(y));

  const toItem = (s: typeof withPrices[number]): StockGridItem => ({
    symbol: s.symbol,
    name: s.name,
    price: s.price,
    change: s.changePercent,
    currency: isIndian(s.yahooSymbol) ? '₹' : '$',
  });

  const Grid = ({ items }: { items: typeof withPrices }) => (
    <div className="grid grid-cols-2 gap-3">
      {items.map(s => (
        <StockCard key={s.symbol} stock={toItem(s)} onClick={() => navigate(`/stock/${s.symbol}`)} />
      ))}
    </div>
  );

  return (
    <div className="space-y-4">
      {gainers.length > 0 && (
        <div className="space-y-2">
          <BannerAdSlot placement="watchlist_gainers_top" />
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-gain/70" />
              <span className="text-[13px] font-semibold text-foreground">Watchlist Gainers</span>
            </div>
            <span className="text-[10px] text-muted-foreground/40 font-mono">Your Picks</span>
          </div>
          <Grid items={gainers} />
        </div>
      )}
      {losers.length > 0 && (
        <div className="space-y-2">
          <BannerAdSlot placement="watchlist_losers_top" />
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-1.5">
              <TrendingDown className="w-3.5 h-3.5 text-loss/70" />
              <span className="text-[13px] font-semibold text-foreground">Watchlist Losers</span>
            </div>
            <span className="text-[10px] text-muted-foreground/40 font-mono">Your Picks</span>
          </div>
          <Grid items={losers} />
        </div>
      )}
    </div>
  );
}

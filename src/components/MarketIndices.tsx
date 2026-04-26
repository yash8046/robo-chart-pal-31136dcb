import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';

export interface MarketTickerItem {
  name: string;
  symbol: string;
  price: number;
  changePercent: number;
  open?: number;
  high?: number;
  low?: number;
  previousClose?: number;
  volume?: number;
}

const INDEX_PLACEHOLDERS: MarketTickerItem[] = [
  { name: 'NIFTY 50', symbol: '^NSEI', price: 23897.95, changePercent: -1.14, open: 24120.4, high: 24210.65, low: 23870.2, previousClose: 24172.55 },
  { name: 'SENSEX', symbol: '^BSESN', price: 76664.21, changePercent: -1.29, open: 77580.6, high: 77802.14, low: 76581.3, previousClose: 77664.38 },
  { name: 'BANKNIFTY', symbol: '^NSEBANK', price: 51200.45, changePercent: 0.45, open: 50982.1, high: 51360.75, low: 50844.25, previousClose: 50971.05 },
];

const POLL_INTERVAL_MS = 15_000;
const STALE_AFTER_MS = 45_000;

const formatIndexPrice = (value: number) => value.toLocaleString('en-IN', { maximumFractionDigits: 2 });

function MarketTickerSkeleton() {
  return (
    <div className="flex min-w-max flex-1 justify-between gap-5">
      {INDEX_PLACEHOLDERS.map((item) => (
        <div key={item.symbol} className="flex min-w-[96px] flex-col gap-1">
          <div className="h-3 w-14 animate-pulse rounded bg-muted" />
          <div className="h-4 w-20 animate-pulse rounded bg-muted" />
          <div className="h-5 w-14 animate-pulse rounded-md bg-muted" />
        </div>
      ))}
    </div>
  );
}

export function MarketTicker({
  items,
  loading = false,
  live = true,
  onSelect,
}: {
  items: MarketTickerItem[];
  loading?: boolean;
  live?: boolean;
  onSelect?: (item: MarketTickerItem) => void;
}) {
  return (
    <div className="-mx-4 border-b border-border bg-transparent px-4 py-2">
      <div className="flex items-center gap-3 overflow-x-auto scrollbar-thin">
        <span className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${live ? 'bg-gain' : 'bg-muted-foreground'}`} />
        {loading ? (
          <MarketTickerSkeleton />
        ) : (
          <div className="flex min-w-max flex-1 items-center justify-between gap-5">
            {items.map((item) => {
              const isPositive = item.changePercent >= 0;
              return (
                <button
                  key={item.symbol}
                  type="button"
                  onClick={() => onSelect?.(item)}
                  className="flex min-w-[96px] flex-col gap-0.5 text-left transition-transform duration-200 active:scale-95"
                >
                  <span className="text-xs font-medium text-muted-foreground">{item.name}</span>
                  <span className="font-mono text-sm font-semibold text-foreground">{formatIndexPrice(item.price)}</span>
                  <span className={`w-fit rounded-md px-2 py-0.5 font-mono text-xs font-medium ${isPositive ? 'bg-gain/10 text-gain' : 'bg-loss/10 text-loss'}`}>
                    {isPositive ? '+' : ''}{item.changePercent.toFixed(2)}%
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export default function MarketIndices() {
  const navigate = useNavigate();
  const [indices, setIndices] = useState<MarketTickerItem[]>(INDEX_PLACEHOLDERS);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function loadIndices() {
      const results = await Promise.allSettled(
        INDEX_PLACEHOLDERS.map(async (item) => {
          const snapshot = await fetchYahooFinanceData(item.symbol, 'SD_1D', false, 'IN', true, true);
          const candles = snapshot.candles || [];
          const latest = candles[candles.length - 1];
          const highs = candles.map((c) => c.high);
          const lows = candles.map((c) => c.low);
          const volumes = candles.map((c) => c.volume);
          const price = snapshot.regularMarketPrice || latest?.close || item.price;
          const previousClose = snapshot.previousClose || item.previousClose || item.price;

          return {
            ...item,
            price,
            previousClose,
            changePercent: previousClose > 0 ? ((price - previousClose) / previousClose) * 100 : item.changePercent,
            open: candles[0]?.open || item.open,
            high: highs.length ? Math.max(...highs) : item.high,
            low: lows.length ? Math.min(...lows) : item.low,
            volume: volumes.length ? volumes[volumes.length - 1] : item.volume,
          };
        }),
      );

      if (cancelled) return;
      const hasSuccess = results.some((result) => result.status === 'fulfilled');
      setIndices((current) => results.map((result, index) => result.status === 'fulfilled' ? result.value : current[index]));
      if (hasSuccess) setLastUpdated(Date.now());
      setLoading(false);
    }

    loadIndices();
    const interval = window.setInterval(loadIndices, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, []);

  const live = lastUpdated > 0 && Date.now() - lastUpdated < STALE_AFTER_MS;

  return (
    <MarketTicker
      items={indices}
      loading={loading}
      live={live}
      onSelect={(item) => navigate(`/stock/${encodeURIComponent(item.symbol)}`)}
    />
  );
}

import { useEffect, useRef, useState, type MouseEvent, type WheelEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { getUsdToInrRate, subscribeToRate, getActiveCurrency } from '@/lib/exchangeRate';
import { useTradingStore } from '@/stores/tradingStore';
import { isGuestMode } from '@/lib/guestMode';

export interface MarketTickerItem {
  name: string;
  symbol: string;
  price: number | string;
  changePercent: number | string;
  open?: number;
  high?: number;
  low?: number;
  previousClose?: number;
  volume?: number;
  /** When 'USD', price is converted to INR using the live mid-market rate before display. */
  quoteCurrency?: 'INR' | 'USD';
  /** Per-troy-ounce → per-gram conversion (gold/silver/palladium futures quote per oz). */
  perGram?: boolean;
  /** Currency symbol to render in front of the price (defaults based on quoteCurrency). */
  displaySymbol?: '₹' | '$' | '';
}

const OUNCE_TO_GRAM = 31.1034768;

const IN_PLACEHOLDERS: MarketTickerItem[] = [
  { name: 'NIFTY 50', symbol: '^NSEI', price: 23897.95, changePercent: -1.14, open: 24120.4, high: 24210.65, low: 23870.2, previousClose: 24172.55 },
  { name: 'SENSEX', symbol: '^BSESN', price: 76664.21, changePercent: -1.29, open: 77580.6, high: 77802.14, low: 76581.3, previousClose: 77664.38 },
  { name: 'BANK NIFTY', symbol: '^NSEBANK', price: 51200.45, changePercent: 0.45, open: 50982.1, high: 51360.75, low: 50844.25, previousClose: 50971.05 },
  { name: 'GOLD /g', symbol: 'GC=F', price: 0, changePercent: 0, quoteCurrency: 'USD', perGram: true },
  { name: 'SILVER /g', symbol: 'SI=F', price: 0, changePercent: 0, quoteCurrency: 'USD', perGram: true },
  { name: 'PALLADIUM /g', symbol: 'PA=F', price: 0, changePercent: 0, quoteCurrency: 'USD', perGram: true },
  { name: 'PLATINUM /g', symbol: 'PL=F', price: 0, changePercent: 0, quoteCurrency: 'USD', perGram: true },
];

const US_PLACEHOLDERS: MarketTickerItem[] = [
  { name: 'S&P 500', symbol: '^GSPC', price: 0, changePercent: 0, quoteCurrency: 'USD' },
  { name: 'NASDAQ', symbol: '^IXIC', price: 0, changePercent: 0, quoteCurrency: 'USD' },
  { name: 'DOW JONES', symbol: '^DJI', price: 0, changePercent: 0, quoteCurrency: 'USD' },
  { name: 'RUSSELL 2000', symbol: '^RUT', price: 0, changePercent: 0, quoteCurrency: 'USD' },
  { name: 'VIX', symbol: '^VIX', price: 0, changePercent: 0, quoteCurrency: 'USD' },
  { name: 'GOLD /g', symbol: 'GC=F', price: 0, changePercent: 0, quoteCurrency: 'USD', perGram: true },
  { name: 'SILVER /g', symbol: 'SI=F', price: 0, changePercent: 0, quoteCurrency: 'USD', perGram: true },
];

const INDEX_CACHE_TTL_MS = 60_000;
const POLL_INTERVAL_MS = 60_000;

// Persist the last known index prices so the ticker (NIFTY 50, SENSEX, …)
// shows the previous values instantly on app open — especially on slower
// Android WebViews — then refreshes from the network in the background.
const INDICES_STORAGE_KEY = 'marketIndices:v1';

function loadStoredIndices(): Record<'IN' | 'US', { items: MarketTickerItem[]; updatedAt: number } | null> {
  try {
    const raw = localStorage.getItem(INDICES_STORAGE_KEY);
    if (!raw) return { IN: null, US: null };
    const parsed = JSON.parse(raw);
    return { IN: parsed?.IN || null, US: parsed?.US || null };
  } catch {
    return { IN: null, US: null };
  }
}

function storeIndices(region: 'IN' | 'US', entry: { items: MarketTickerItem[]; updatedAt: number }) {
  try {
    const current = loadStoredIndices();
    current[region] = entry;
    localStorage.setItem(INDICES_STORAGE_KEY, JSON.stringify(current));
  } catch {}
}

const cachedIndices: Record<'IN' | 'US', { items: MarketTickerItem[]; updatedAt: number } | null> =
  typeof window !== 'undefined' ? loadStoredIndices() : { IN: null, US: null };
const indicesRequests: Record<'IN' | 'US', Promise<MarketTickerItem[]> | null> = { IN: null, US: null };


const parseMarketNumber = (value: number | string | undefined) => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const parsed = Number(value.replace(/[,%₹+]/g, ''));
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
};

const formatIndexPrice = (item: MarketTickerItem) => {
  const value = item.price;
  if (typeof value === 'string' && value.trim()) return value.replace(/^₹/, '');
  const parsed = parseMarketNumber(value);
  if (parsed <= 0) return '—';
  const symbol = item.displaySymbol ?? (item.quoteCurrency === 'USD' ? '₹' : '');
  const locale = symbol === '$' ? 'en-US' : 'en-IN';
  const formatted = parsed.toLocaleString(locale, { maximumFractionDigits: 2 });
  return `${symbol}${formatted}`;
};

const formatChangePercent = (value: number | string) => {
  if (typeof value === 'string' && value.includes('%')) return value;
  const parsed = parseMarketNumber(value);
  return `${parsed >= 0 ? '+' : ''}${parsed.toFixed(2)}%`;
};

function MarketTickerSkeleton() {
  return (
    <div className="flex min-w-max items-center gap-x-6">
      {IN_PLACEHOLDERS.map((item) => (
        <div key={item.symbol} className="flex items-center gap-x-2">
          <div className="h-4 w-16 animate-pulse rounded bg-muted" />
          <div className="h-4 w-20 animate-pulse rounded bg-muted" />
          <div className="h-6 w-14 animate-pulse rounded-md bg-muted" />
        </div>
      ))}
    </div>
  );
}

export function MarketTicker({
  items,
  loading = false,
  onSelect,
}: {
  items: MarketTickerItem[];
  loading?: boolean;
  onSelect?: (item: MarketTickerItem) => void;
}) {
  const dragState = useRef({ active: false, startX: 0, scrollLeft: 0 });

  const handleWheel = (event: WheelEvent<HTMLDivElement>) => {
    const target = event.currentTarget;
    if (target.scrollWidth <= target.clientWidth) return;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (!delta) return;
    event.preventDefault();
    target.scrollLeft += delta;
  };

  const handleMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.currentTarget;
    if (target.scrollWidth <= target.clientWidth) return;
    dragState.current = { active: true, startX: event.clientX, scrollLeft: target.scrollLeft };
  };

  const handleMouseMove = (event: MouseEvent<HTMLDivElement>) => {
    if (!dragState.current.active) return;
    event.preventDefault();
    event.currentTarget.scrollLeft = dragState.current.scrollLeft - (event.clientX - dragState.current.startX);
  };

  const stopDragging = () => {
    dragState.current.active = false;
  };

  return (
    <div className="-mx-4 max-w-[calc(100%+2rem)] border-b border-border bg-transparent px-4 py-2">
      <div
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseLeave={stopDragging}
        onMouseUp={stopDragging}
        className="flex w-full cursor-grab touch-pan-x select-none items-center gap-x-6 overflow-x-auto overscroll-x-contain whitespace-nowrap active:cursor-grabbing [-webkit-overflow-scrolling:touch] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {loading ? (
          <MarketTickerSkeleton />
        ) : (
          <div className="flex w-max min-w-max items-center gap-x-5">
            {items.map((item) => {
              const changeValue = parseMarketNumber(item.changePercent);
              const isPositive = changeValue >= 0;
              return (
                <button
                  key={item.symbol}
                  type="button"
                  onClick={() => onSelect?.(item)}
                  className="flex shrink-0 items-center gap-x-2 whitespace-nowrap text-left transition-transform duration-100 active:scale-95"
                >
                  <span className="text-[12px] font-medium text-muted-foreground">{item.name}</span>
                  <span className="font-mono text-[12px] font-medium text-foreground">{formatIndexPrice(item)}</span>
                  <span className={`rounded-md px-1.5 py-[2px] font-mono text-[12px] font-medium ${isPositive ? 'bg-gain/10 text-gain' : 'bg-loss/10 text-loss'}`}>
                    {formatChangePercent(item.changePercent)}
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

function resolveHomeRegion(storeRegion: 'IN' | 'US'): 'IN' | 'US' {
  // The store's `marketRegion` flips automatically when the user opens a US
  // chart (ChartsPage / StockDetailPage), so we can't trust it as the user's
  // home market. Prefer the explicit guest choice only while guest mode is on,
  // then the logged-in user's display-currency hint, then the store value.
  try {
    const guest = isGuestMode() ? localStorage.getItem('algoinsight_guest_region_chosen') : null;
    if (guest === 'US' || guest === 'IN') return guest;
  } catch {}
  try {
    if (getActiveCurrency() === 'USD') return 'US';
    if (getActiveCurrency() === 'INR') return 'IN';
  } catch {}
  return storeRegion;
}

export default function MarketIndices() {
  const navigate = useNavigate();
  const storeRegion = useTradingStore((s) => s.marketRegion);
  const marketRegion = resolveHomeRegion(storeRegion);
  const placeholders = marketRegion === 'US' ? US_PLACEHOLDERS : IN_PLACEHOLDERS;
  const [indices, setIndices] = useState<MarketTickerItem[]>(cachedIndices[marketRegion]?.items || placeholders);
  const [loading, setLoading] = useState(!cachedIndices[marketRegion]);
  const [usdToInr, setUsdToInr] = useState(85.5);

  useEffect(() => {
    getUsdToInrRate().then(setUsdToInr).catch(() => {});
    const unsub = subscribeToRate(setUsdToInr);
    return unsub;
  }, []);

  useEffect(() => {
    let cancelled = false;
    const region = marketRegion;
    const regionPlaceholders = region === 'US' ? US_PLACEHOLDERS : IN_PLACEHOLDERS;

    // Reset visible items immediately when switching regions so the user
    // doesn't see the previous region's tickers while the new ones load.
    const cachedForRegion = cachedIndices[region];
    if (cachedForRegion) {
      setIndices(cachedForRegion.items);
      setLoading(false);
    } else {
      setIndices(regionPlaceholders);
      setLoading(true);
    }

    async function loadIndices() {
      const cached = cachedIndices[region];
      if (cached && Date.now() - cached.updatedAt < INDEX_CACHE_TTL_MS) {
        if (!cancelled) {
          setIndices(cached.items);
          setLoading(false);
        }
        return;
      }

      indicesRequests[region] ||= Promise.allSettled(
        regionPlaceholders.map(async (item, index) => {
          const itemRegion = item.quoteCurrency === 'USD' ? 'US' : 'IN';
          // Last known good value for this ticker — used so a failed/partial
          // quote can never flip a real price back to 0 ("—" flicker).
          const previous = cachedIndices[region]?.items?.[index];
          const previousPrice = parseMarketNumber(previous?.price);
          const snapshot = await fetchYahooFinanceData(item.symbol, 'SD_1D', false, itemRegion, false, true);
          const candles = snapshot.candles || [];
          const latest = candles[candles.length - 1];
          const highs = candles.map((c) => c.high);
          const lows = candles.map((c) => c.low);
          const volumes = candles.map((c) => c.volume);
          let price = parseMarketNumber(snapshot.regularMarketPrice || latest?.close || item.price);
          let previousClose = parseMarketNumber(snapshot.previousClose || item.previousClose || item.price);

          // In IN region, USD-quoted metals are converted to INR (per gram).
          // In US region, leave USD prices as-is so users see native $ values.
          if (item.quoteCurrency === 'USD' && region === 'IN') {
            const factor = item.perGram ? usdToInr / OUNCE_TO_GRAM : usdToInr;
            price = price * factor;
            previousClose = previousClose * factor;
          }

          // Empty/failed quote → keep the last known good value instead of 0.
          if (!(price > 0) && previousPrice > 0 && previous) return previous;

          return {
            ...item,
            displaySymbol: (region === 'US' ? '$' : (item.quoteCurrency === 'USD' ? '₹' : '')) as '$' | '₹' | '',
            price,
            previousClose,
            changePercent: previousClose > 0 ? ((price - previousClose) / previousClose) * 100 : parseMarketNumber(item.changePercent),
            open: candles[0]?.open || item.open,
            high: highs.length ? Math.max(...highs) : item.high,
            low: lows.length ? Math.min(...lows) : item.low,
            volume: volumes.length ? volumes[volumes.length - 1] : item.volume,
          };
        }),
      ).then((results) => {
        const baseItems = cachedIndices[region]?.items || regionPlaceholders;
        return results.map((result, index) => result.status === 'fulfilled' ? result.value : baseItems[index]);
      }).finally(() => {
        indicesRequests[region] = null;
      });

      const nextItems = await indicesRequests[region]!;

      if (cancelled) return;
      cachedIndices[region] = { items: nextItems, updatedAt: Date.now() };
      storeIndices(region, cachedIndices[region]!);
      setIndices(nextItems);
      setLoading(false);
    }

    loadIndices();
    const interval = window.setInterval(loadIndices, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [usdToInr, marketRegion]);

  return (
    <MarketTicker
      items={indices}
      loading={loading}
      onSelect={(item) => {
        // Metals: open the underlying futures symbol in the stock detail view
        navigate(`/stock/${encodeURIComponent(item.symbol)}`);
      }}
    />
  );
}

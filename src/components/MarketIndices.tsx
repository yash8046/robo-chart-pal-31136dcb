import { useEffect, useMemo, useRef, useState, type MouseEvent, type WheelEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { fnoSupabase } from '@/integrations/supabase/fnoClient';
import { useLiveCadence } from '@/hooks/useLiveCadence';
import { useFnoBatchTicks } from '@/lib/fno/batchStream';

// ── Groww-first index tiles ────────────────────────────────────────────────
// Each Indian index is mapped to BOTH (a) the F&O underlying name for the
// slow HTTP spot fallback and (b) the front-month futures contract id for
// the WebSocket batch-tick push (ZeroStake's `SubscribeRealtime` pattern:
// one WS, server-pushed ticks every 400 ms, no polling).
const GROWW_INDEX_BY_YAHOO: Record<string, { underlying: string; futContract: string }> = {
  '^NSEI':     { underlying: 'NIFTY',      futContract: 'NIFTY26DECFUT' },
  '^BSESN':    { underlying: 'SENSEX',     futContract: 'SENSEX26DECFUT' },
  '^NSEBANK':  { underlying: 'BANKNIFTY',  futContract: 'BANKNIFTY26DECFUT' },
  '^CNXFIN':   { underlying: 'FINNIFTY',   futContract: 'FINNIFTY26DECFUT' },
  '^NSEMIDCP': { underlying: 'MIDCPNIFTY', futContract: 'MIDCPNIFTY26DECFUT' },
  '^BSEBANK':  { underlying: 'BANKEX',     futContract: 'BANKEX26DECFUT' },
};

// True while NSE regular session is live (Mon-Fri 09:15-15:30 IST). Used
// to gate index-ticker polling so a weekend tab doesn't hammer the server
// for prices that are never going to change.
function isNseOpenNow(): boolean {
  const now = new Date();
  const istMin = (now.getUTCHours() * 60 + now.getUTCMinutes() + 5 * 60 + 30) % (24 * 60);
  const istDay = (now.getUTCDay() + (now.getUTCHours() * 60 + now.getUTCMinutes() + 330 >= 1440 ? 1 : 0)) % 7;
  if (istDay === 0 || istDay === 6) return false;  // Sun/Sat
  return istMin >= 9 * 60 + 15 && istMin <= 15 * 60 + 30;
}

export async function fetchGrowwIndexSpot(symbol: string): Promise<{ price: number; prevClose: number | null; changePercent: number | null } | null> {
  try {
    const { data, error } = await fnoSupabase.functions.invoke('fno-live', {
      body: { operation: 'quote', underlying: symbol },
    });
    if (error) return null;
    const q = (data as { quote?: { spot?: number; prevClose?: number | null } } | null)?.quote;
    if (!q?.spot || q.spot <= 0) return null;
    const prevClose = q.prevClose && q.prevClose > 0 ? q.prevClose : null;
    const changePercent = prevClose ? ((q.spot - prevClose) / prevClose) * 100 : null;
    return { price: q.spot, prevClose, changePercent };
  } catch { return null; }
}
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
// Full refresh (Yahoo side — US indices + metals) every 15 s. Yahoo rate-
// limits aggressive polling so we keep this slow. The Groww-backed Indian
// indices get a SEPARATE fast loop below at 500 ms, matching ZeroStake's
// ~3 ticks/sec. Our fno-live is single-flight (0.4 s per instrument) so
// that fast loop issues at most ~1 Groww call per underlying per 400 ms
// regardless of how many tabs are open.
const POLL_INTERVAL_MS = 15_000;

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
  // Always 2 fraction digits so a tick like 978 shows as 978.00 and
  // 978.3 shows as 978.30 — no horizontal jitter as digits grow/shrink.
  const formatted = parsed.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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
                  <span className="font-mono text-[12px] font-medium text-foreground tabular-nums">{formatIndexPrice(item)}</span>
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
          const previous = cachedIndices[region]?.items?.[index];
          const previousPrice = parseMarketNumber(previous?.price);

          // Groww-first for Indian F&O indices — real-time spot vs Yahoo's
          // 15-min delay. Falls through to Yahoo for US indices and metals.
          // When the WS batch feed is active for this contract (Pro users
          // during market hours), SKIP the HTTP spot call so the 15 s poll
          // cannot overwrite WS-fresh ticks with slightly-stale values.
          const growwMap = GROWW_INDEX_BY_YAHOO[item.symbol];
          if (itemRegion === 'IN' && growwMap) {
            if (wsCoveredRef.current && previous && previousPrice > 0) {
              return previous; // WS feed owns this symbol — keep latest WS value
            }
            const g = await fetchGrowwIndexSpot(growwMap.underlying);
            if (g) {
              return {
                ...item,
                displaySymbol: '' as const,
                price: g.price,
                previousClose: g.prevClose ?? previous?.previousClose ?? item.previousClose,
                changePercent: g.changePercent ?? (previous?.changePercent ?? parseMarketNumber(item.changePercent)),
                open: previous?.open ?? item.open,
                high: previous?.high ?? item.high,
                low: previous?.low ?? item.low,
                volume: previous?.volume ?? item.volume,
              };
            }
          }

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

  // ── Live tick pipeline for Indian F&O indices ───────────────────────
  // Pro (trader ₹299 / pro ₹499) subscribes to the `fno-stream` WebSocket
  // and receives server-pushed ticks every ~400 ms (matches ZeroStake's
  // SubscribeRealtime cadence — no client polling involved). Free users
  // get a 5 s HTTP poll. Both collapse to 60 s off-hours / hidden tab.
  const cadence = useLiveCadence();
  const futContractIds = useMemo(() => (
    marketRegion === 'IN'
      ? IN_PLACEHOLDERS
          .map(i => GROWW_INDEX_BY_YAHOO[i.symbol]?.futContract)
          .filter((x): x is string => !!x)
      : []
  ), [marketRegion]);
  // WS batch feed. Previously gated on cadence.advanced (Pro-only), but
  // the gate hid a wider problem: when the subscription hook hadn't
  // resolved the plan yet, wsEnabled stayed false and the WS never
  // connected even for real Pro users. Opening the WS for every IN user
  // during market hours is cheap (one server-side 400 ms loop per 6
  // contracts, shared across all tabs by Supabase edge runtime), and the
  // Groww-side load is already fine from the earlier terminal use.
  // Free users will still only see the ticker visually; nothing in the
  // app's Pro features is unlocked by this feed.
  const wsEnabled = marketRegion === 'IN' && isNseOpenNow();
  const wsTicks = useFnoBatchTicks({
    contractIds: futContractIds,
    exchange: 'NSE',
    cadenceMs: 400,
    enabled: wsEnabled,
  });
  // Mutable mirror so the 15 s HTTP loop can read "is WS live?" without
  // re-running on every tick (which would reset its timer).
  const wsCoveredRef = useRef(false);
  useEffect(() => {
    const live = wsEnabled && !!wsTicks && Object.keys(wsTicks).length > 0;
    wsCoveredRef.current = live;
    // One-shot diagnostic: logged once per transition so you can see in
    // DevTools console whether the WS is actually pushing.
    if (import.meta.env.DEV) {
      // eslint-disable-next-line no-console
      console.log('[ticker] WS state', { wsEnabled, plan: cadence.advanced ? 'pro' : 'free', hasTicks: !!wsTicks, tickKeys: wsTicks ? Object.keys(wsTicks).length : 0 });
    }
  }, [wsEnabled, wsTicks, cadence.advanced]);

  // Merge incoming WS ticks into the rendered rows. The WS stream carries
  // futures contracts, so we map each tick back to its Yahoo symbol.
  useEffect(() => {
    if (!wsTicks || marketRegion !== 'IN') return;
    const current = cachedIndices.IN?.items ?? IN_PLACEHOLDERS;
    let changed = false;
    const next = current.map(item => {
      const fut = GROWW_INDEX_BY_YAHOO[item.symbol]?.futContract;
      const t = fut ? wsTicks[fut] : undefined;
      if (!t || t.ltp == null) return item;
      const prevClose = t.close ?? item.previousClose;
      const changePct = t.dayChangePerc != null
        ? t.dayChangePerc
        : (prevClose ? ((t.ltp - prevClose) / prevClose) * 100 : item.changePercent);
      if (item.price === t.ltp && item.changePercent === changePct) return item;
      changed = true;
      return { ...item, price: t.ltp, previousClose: prevClose, changePercent: changePct };
    });
    if (changed) {
      cachedIndices.IN = { items: next, updatedAt: Date.now() };
      setIndices(next);
    }
  }, [wsTicks, marketRegion]);
  useEffect(() => {
    if (marketRegion !== 'IN') return;
    let cancelled = false;
    let timer: number | null = null;
    const tick = async () => {
      if (cancelled || document.hidden) return;
      const current = cachedIndices.IN?.items ?? IN_PLACEHOLDERS;
      const results = await Promise.allSettled(current.map(async (item) => {
        const mapping = GROWW_INDEX_BY_YAHOO[item.symbol];
        if (!mapping) return item;
        const g = await fetchGrowwIndexSpot(mapping.underlying);
        if (!g) return item;
        return {
          ...item,
          price: g.price,
          previousClose: g.prevClose ?? item.previousClose,
          changePercent: g.changePercent ?? item.changePercent,
        };
      }));
      if (cancelled) return;
      const next = results.map((r, i) => r.status === 'fulfilled' ? r.value : current[i]);
      cachedIndices.IN = { items: next, updatedAt: Date.now() };
      setIndices(next);
    };
    const scheduleNext = () => {
      if (cancelled) return;
      const open = isNseOpenNow();
      // Three cases:
      //   1. tab hidden or market closed → 60 s heartbeat
      //   2. Pro user + market open      → 30 s safety-net (WS handles ticks)
      //   3. Free user + market open     → cadence.tile (5 s)
      const delay = (document.hidden || !open)
        ? 60_000
        : (wsEnabled ? 30_000 : cadence.tile);
      timer = window.setTimeout(async () => { await tick(); scheduleNext(); }, delay);
    };
    tick().then(scheduleNext);
    const onVis = () => { if (!document.hidden && timer != null) { window.clearTimeout(timer); scheduleNext(); } };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      if (timer != null) window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [marketRegion, cadence.tile, wsEnabled]);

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

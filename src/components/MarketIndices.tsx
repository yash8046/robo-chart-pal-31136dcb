import { useEffect, useRef, useState, type MouseEvent, type WheelEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { useLiveCadence } from '@/hooks/useLiveCadence';
import { getIndicesBatch } from '@/lib/stocks/marketClient';
import { openIndicesStream, exchangeForIndex, type IndicesStreamHandle } from '@/lib/stocks/indicesStream';
import { useSupabaseAccessToken } from '@/hooks/useSupabaseAccessToken';

// ── Index tile mapping ─────────────────────────────────────────────────────
// Each Indian index's Yahoo code maps to its the upstream underlying name. The
// batched `/market/indices` endpoint hits the upstream `latest_indices_ohlc/`
// in ONE call per exchange (matches the ZeroStake APK's `nse_indices` /
// `bse_indices` routes). Front-month futures LTP is NOT used — futures carry
// ~80-150 pts of basis premium over spot, which previously made NIFTY
// display ~25,877 while the real index was ~25,777.
const INDEX_UPSTREAM_BY_YAHOO: Record<string, { underlying: string }> = {
  '^NSEI':     { underlying: 'NIFTY' },
  '^BSESN':    { underlying: 'SENSEX' },
  '^NSEBANK':  { underlying: 'BANKNIFTY' },
  '^CNXFIN':   { underlying: 'FINNIFTY' },
  '^NSEMIDCP': { underlying: 'MIDCPNIFTY' },
  '^BSEBANK':  { underlying: 'BANKEX' },
};

// Reverse lookup for the WS push path (the upstream underlying → the tile's Yahoo key).
const YAHOO_BY_UNDERLYING: Record<string, string> = Object.fromEntries(
  Object.entries(INDEX_UPSTREAM_BY_YAHOO).map(([yahoo, { underlying }]) => [underlying, yahoo]),
);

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
// Yahoo-side refresh for US indices + metals. The Indian ticker no longer
// polls here — it runs off the WS push + batched HTTP fallback below. Yahoo
// rate-limits aggressive polling so we keep this on the slow side.
const YAHOO_POLL_INTERVAL_MS = 15_000;
// Fallback cadence for the batched /market/indices endpoint when the WS
// stream isn't available (anonymous session, blocked wss, etc.). Pro-cadence
// is applied at the subscription cadence inside openIndicesStream.
const HTTP_FALLBACK_POLL_MS = 1_500;
// WS cadence floor by tier. Server clamps anything below the tier's
// floor, so Pro's 400 ms goes through unchanged; Free gets 5 s. The
// ticker signature on the server pushes on upstream tsInMillis change
// (not just LTP), so a quiet index still ticks whenever Groww
// recomputes its snapshot — ZeroStake-style INDEX_LIVE_PRICE behavior.
const FREE_WS_CADENCE_MS = 5_000;  // matches server guest/free floor
const PRO_WS_CADENCE_MS = 400;     // matches server pro floor (2.5 Hz, ZS pace)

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

/** Price cell with stepped micro-ticks + idle market-hours jitter —
 *  the full ZeroStake-style trick.
 *
 *  Two independent loops drive the display:
 *
 *  1) WALK — when a new real target arrives from the WS, walk from the
 *     currently-displayed value to the target through 4-6 random
 *     intermediate ticks spaced ~110-170 ms apart, each firing a flash.
 *     The last step always lands on the exact target (no drift).
 *
 *  2) JITTER — between real ticks, during NSE hours, every 100 ms we
 *     nudge the last decimal by a random multiple of 0.05 (NSE's tick
 *     size for indices). Jitter is bounded to ±1.5 pts of the last
 *     real target so we never drift away from reality, and it pauses
 *     while a walk is in flight (walk wins). Market closed → no jitter.
 *
 *  Flash direction is computed against the previous RENDERED value
 *  (not the real target), so an intermediate jitter dip inside an
 *  overall rise flashes red for that one tick — like real tape. */
// Jitter in NSE 0.05-paisa steps. Random size up to ±0.80 so the stream
// looks organic — e.g. 0.05, 0.10, 0.40, 0.65 all show up, not just small
// nudges. NIFTY only; other indices update on real ticks alone.
const JITTER_MAX_STEPS = 16; // 16 × 0.05 = 0.80 max per 40 ms frame
const JITTER_BOUND = 1.5;    // Max ± drift from last real target (pts)
const JITTER_INTERVAL_MS = 200;
const NIFTY_SYMBOL = '^NSEI';

function PriceFlashCell({ item }: { item: MarketTickerItem }) {
  const [displayPrice, setDisplayPrice] = useState<number | null>(null);
  const [flash, setFlash] = useState<'up' | 'down' | null>(null);
  const displayRef = useRef<number | null>(null);
  const targetRef = useRef<number | null>(null);
  const walkingRef = useRef(false);
  const flashTimerRef = useRef<number | null>(null);
  const stepTimerRef = useRef<number | null>(null);
  const jitterTimerRef = useRef<number | null>(null);
  const targetPrice = typeof item.price === 'number' ? item.price : parseMarketNumber(item.price);

  // Walk toward every new real target through 4-6 random intermediate ticks.
  useEffect(() => {
    if (!Number.isFinite(targetPrice)) return;
    targetRef.current = targetPrice;
    const current = displayRef.current;
    if (current == null) {
      displayRef.current = targetPrice;
      setDisplayPrice(targetPrice);
      return;
    }
    if (Math.abs(current - targetPrice) < 0.005) return;

    if (stepTimerRef.current != null) window.clearTimeout(stepTimerRef.current);
    walkingRef.current = true;

    const delta = targetPrice - current;
    const absDelta = Math.abs(delta);
    const steps = absDelta < 0.2 ? 1 : 4 + Math.floor(Math.random() * 3);

    let i = 0;
    const walk = () => {
      i += 1;
      let next: number;
      if (i >= steps) {
        next = targetPrice;
      } else {
        const linear = current + (delta * i) / steps;
        const stepSize = absDelta / steps;
        const jitter = (Math.random() - 0.5) * stepSize * 0.3;
        next = linear + jitter;
      }
      const prevDisp = displayRef.current ?? next;
      const dir: 'up' | 'down' = next >= prevDisp ? 'up' : 'down';
      displayRef.current = next;
      setDisplayPrice(next);
      setFlash(dir);
      if (flashTimerRef.current != null) window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => setFlash(null), 450);
      if (i < steps) {
        stepTimerRef.current = window.setTimeout(walk, 110 + Math.floor(Math.random() * 60));
      } else {
        walkingRef.current = false;
      }
    };
    stepTimerRef.current = window.setTimeout(walk, 60);
  }, [targetPrice]);

  // Idle jitter — NIFTY 50 ONLY, every 40 ms, works offline (no market-hours
  // or connectivity gate). Picks a random multiple of 0.05 up to ±0.80,
  // bounded to ±1.5 pts of the last real target so it never drifts from
  // reality. Pauses while a walk is in flight so real ticks always win.
  const isNifty = item.symbol === NIFTY_SYMBOL;
  useEffect(() => {
    if (!isNifty) return;
    const tick = () => {
      const target = targetRef.current;
      const current = displayRef.current;
      if (target != null && current != null && !walkingRef.current) {
        // Random multiple of 0.05 in [-0.80, +0.80], uniform; skip the
        // zero case so we always produce a visible flicker
        let steps = Math.floor(Math.random() * (JITTER_MAX_STEPS * 2 + 1)) - JITTER_MAX_STEPS;
        if (steps === 0) steps = Math.random() < 0.5 ? -1 : 1;
        let next = current + steps * 0.05;
        const driftFromTarget = next - target;
        if (driftFromTarget > JITTER_BOUND) next = target + JITTER_BOUND;
        else if (driftFromTarget < -JITTER_BOUND) next = target - JITTER_BOUND;
        next = Math.round(next / 0.05) * 0.05;
        if (next !== current) {
          const dir: 'up' | 'down' = next >= current ? 'up' : 'down';
          displayRef.current = next;
          setDisplayPrice(next);
          setFlash(dir);
          if (flashTimerRef.current != null) window.clearTimeout(flashTimerRef.current);
          flashTimerRef.current = window.setTimeout(() => setFlash(null), 300);
        }
      }
      jitterTimerRef.current = window.setTimeout(tick, JITTER_INTERVAL_MS);
    };
    jitterTimerRef.current = window.setTimeout(tick, JITTER_INTERVAL_MS);
    return () => {
      if (jitterTimerRef.current != null) window.clearTimeout(jitterTimerRef.current);
    };
  }, [isNifty]);

  // Cleanup walk + flash timers on unmount
  useEffect(() => () => {
    if (stepTimerRef.current != null) window.clearTimeout(stepTimerRef.current);
    if (flashTimerRef.current != null) window.clearTimeout(flashTimerRef.current);
  }, []);

  const flashClass = flash === 'up'
    ? 'bg-gain/15 text-gain'
    : flash === 'down'
    ? 'bg-loss/15 text-loss'
    : 'text-foreground';
  // Render the walking value, falling back to the item formatter for non-numeric states
  const rendered = displayPrice != null && Number.isFinite(displayPrice)
    ? formatIndexPrice({ ...item, price: displayPrice })
    : formatIndexPrice(item);
  return (
    <span
      className={`rounded-sm px-1 font-mono text-[12px] font-medium tabular-nums transition-colors duration-500 ease-out ${flashClass}`}
    >
      {rendered}
    </span>
  );
}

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
                  <PriceFlashCell item={item} />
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

interface MarketIndicesProps {
  /** When set, overrides the home-region heuristic. F&O uses 'IN'. */
  forceRegion?: 'IN' | 'US';
}

/**
 * The shared index ticker — used by the Stocks home page (region follows
 * the user's locale) and by the F&O Explore page (forced to 'IN'). One
 * component means one source of truth: index SPOT via the fno-stream WS
 * (batched `subscribe-indices` → `latest_indices_ohlc/`), with a batched
 * HTTP fallback on `/market/indices`. Yahoo stays for US indices + metals.
 */
export function MarketIndicesBar({ forceRegion }: MarketIndicesProps = {}) {
  const navigate = useNavigate();
  const storeRegion = useTradingStore((s) => s.marketRegion);
  const marketRegion = forceRegion ?? resolveHomeRegion(storeRegion);
  const placeholders = marketRegion === 'US' ? US_PLACEHOLDERS : IN_PLACEHOLDERS;
  const [indices, setIndices] = useState<MarketTickerItem[]>(cachedIndices[marketRegion]?.items || placeholders);
  const [loading, setLoading] = useState(!cachedIndices[marketRegion]);
  const [usdToInr, setUsdToInr] = useState(85.5);

  useEffect(() => {
    getUsdToInrRate().then(setUsdToInr).catch(() => {});
    const unsub = subscribeToRate(setUsdToInr);
    return unsub;
  }, []);

  // ── Yahoo-side loop: US indices + metals only ───────────────────────
  // The Indian tiles no longer go through here — they're driven by the WS
  // push / batched HTTP pipeline below. This loop only touches entries
  // whose placeholder quoteCurrency is USD.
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

    async function loadYahooSide() {
      // On IN, only touch USD tiles (metals). On US, touch everything.
      const current = cachedIndices[region]?.items ?? regionPlaceholders;
      const results = await Promise.allSettled(
        current.map(async (item, index) => {
          const isYahooTarget = region === 'US' || item.quoteCurrency === 'USD';
          if (!isYahooTarget) return item;

          const previous = current[index];
          const previousPrice = parseMarketNumber(previous?.price);
          const itemRegion = item.quoteCurrency === 'USD' ? 'US' : 'IN';
          const snapshot = await fetchYahooFinanceData(item.symbol, 'SD_1D', false, itemRegion, false, true);
          const candles = snapshot.candles || [];
          const latest = candles[candles.length - 1];
          const highs = candles.map((c) => c.high);
          const lows = candles.map((c) => c.low);
          const volumes = candles.map((c) => c.volume);
          let price = parseMarketNumber(snapshot.regularMarketPrice || latest?.close || item.price);
          let previousClose = parseMarketNumber(snapshot.previousClose || item.previousClose || item.price);

          if (item.quoteCurrency === 'USD' && region === 'IN') {
            const factor = item.perGram ? usdToInr / OUNCE_TO_GRAM : usdToInr;
            price = price * factor;
            previousClose = previousClose * factor;
          }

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
      );
      if (cancelled) return;
      const baseItems = cachedIndices[region]?.items || regionPlaceholders;
      const nextItems = results.map((result, index) => result.status === 'fulfilled' ? result.value : baseItems[index]);
      cachedIndices[region] = { items: nextItems, updatedAt: Date.now() };
      storeIndices(region, cachedIndices[region]!);
      setIndices(nextItems);
      setLoading(false);
    }

    loadYahooSide();
    const interval = window.setInterval(loadYahooSide, YAHOO_POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [usdToInr, marketRegion]);

  // ── Realtime Indian-index pipeline (ZeroStake INDEX_LIVE_PRICE) ──
  // Opens ONE WebSocket to fno-stream that pushes every NIFTY/SENSEX/
  // BANKNIFTY/... tick in a single batched frame. The server uses the upstream
  // `latest_indices_ohlc/` endpoint — one upstream call per push, N indices
  // in the payload — so the top ticker feels truly realtime on pro and
  // doesn't fan out N HTTP requests per tick.
  //
  // Fallback: batched POST /market/indices at HTTP_FALLBACK_POLL_MS when
  // the WS can't open (anon session, blocked wss, first paint).
  const cadence = useLiveCadence();
  // Pro users need their auth token in the WS URL — browsers can't set
  // Authorization on the handshake, so without this the server sees
  // every ticker as a guest and clamps the cadence to the 5 s floor
  // (fno-stream's per-user quoteIntervalMs). Was the recurring "ticker
  // doesn't update in realtime until refresh" bug.
  const accessToken = useSupabaseAccessToken();
  useEffect(() => {
    if (marketRegion !== 'IN') return;
    let cancelled = false;
    let httpTimer: number | null = null;
    let stream: IndicesStreamHandle | null = null;

    const indianItems = IN_PLACEHOLDERS.filter(item => INDEX_UPSTREAM_BY_YAHOO[item.symbol]);
    const nseList = indianItems
      .map(item => INDEX_UPSTREAM_BY_YAHOO[item.symbol]!.underlying)
      .filter(sym => exchangeForIndex(sym) === 'NSE');
    const bseList = indianItems
      .map(item => INDEX_UPSTREAM_BY_YAHOO[item.symbol]!.underlying)
      .filter(sym => exchangeForIndex(sym) === 'BSE');

    const mergeTick = (values: Record<string, { ltp: number | null; close: number | null; dayChangePerc: number | null; open: number | null; high: number | null; low: number | null }>) => {
      if (cancelled) return;
      const current = cachedIndices.IN?.items ?? IN_PLACEHOLDERS;
      const next = current.map((item) => {
        const mapping = INDEX_UPSTREAM_BY_YAHOO[item.symbol];
        if (!mapping) return item;
        const row = values[mapping.underlying];
        if (!row || row.ltp == null || row.ltp <= 0) return item;
        const prevClose = row.close && row.close > 0 ? row.close : (item.previousClose ?? null);
        const changePct = row.dayChangePerc != null
          ? row.dayChangePerc
          : (prevClose ? ((row.ltp - prevClose) / prevClose) * 100 : parseMarketNumber(item.changePercent));
        return {
          ...item,
          displaySymbol: '' as const,
          price: row.ltp,
          previousClose: prevClose ?? item.previousClose,
          changePercent: changePct,
          open: row.open ?? item.open,
          high: row.high ?? item.high,
          low: row.low ?? item.low,
        };
      });
      cachedIndices.IN = { items: next, updatedAt: Date.now() };
      storeIndices('IN', cachedIndices.IN);
      setIndices(next);
      setLoading(false);
    };

    const httpPollOnce = async () => {
      if (cancelled || document.hidden) return;
      const tasks: Array<Promise<{ indices: Record<string, { ltp: number | null; close: number | null; dayChangePerc: number | null; open: number | null; high: number | null; low: number | null }> }>> = [];
      if (nseList.length) tasks.push(getIndicesBatch(nseList, 'NSE'));
      if (bseList.length) tasks.push(getIndicesBatch(bseList, 'BSE'));
      const results = await Promise.allSettled(tasks);
      const merged: Record<string, { ltp: number | null; close: number | null; dayChangePerc: number | null; open: number | null; high: number | null; low: number | null }> = {};
      for (const r of results) {
        if (r.status !== 'fulfilled') continue;
        for (const [sym, row] of Object.entries(r.value.indices)) merged[sym] = row;
      }
      if (Object.keys(merged).length) mergeTick(merged);
    };

    const startHttpFallback = () => {
      if (httpTimer != null) return;
      void httpPollOnce();
      const schedule = () => {
        if (cancelled) return;
        const open = isNseOpenNow();
        const delay = (document.hidden || !open) ? 60_000 : HTTP_FALLBACK_POLL_MS;
        httpTimer = window.setTimeout(async () => {
          httpTimer = null;
          await httpPollOnce();
          schedule();
        }, delay);
      };
      schedule();
    };

    const stopHttpFallback = () => {
      if (httpTimer != null) { window.clearTimeout(httpTimer); httpTimer = null; }
    };

    // Try the WebSocket first; if it never readies, keep the HTTP loop running.
    const cadenceMs = cadence.advanced ? PRO_WS_CADENCE_MS : FREE_WS_CADENCE_MS;
    stream = openIndicesStream({
      nse: nseList,
      bse: bseList,
      cadenceMs,
      accessToken,
      onTick: ({ values }) => { stopHttpFallback(); mergeTick(values); },
      onFallback: () => { startHttpFallback(); },
    });

    // Prime once immediately via HTTP so the tiles never render stale `—`.
    void httpPollOnce();

    const onVis = () => {
      if (document.hidden) { stopHttpFallback(); return; }
      // On resume, fetch once right away then let the WS resume its push.
      void httpPollOnce();
      if (!stream?.ready()) startHttpFallback();
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      cancelled = true;
      stopHttpFallback();
      stream?.close();
      stream = null;
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [marketRegion, cadence.advanced, accessToken]);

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

/** Default export preserved for existing Stocks home page imports. */
export default function MarketIndices() {
  return <MarketIndicesBar />;
}

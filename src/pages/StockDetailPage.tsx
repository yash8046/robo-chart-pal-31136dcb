import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { ArrowLeft, TrendingUp, TrendingDown, BarChart3, DollarSign, Activity, Building2, Target, ArrowUpRight, ArrowDownRight, CandlestickChart, Layers, ChevronDown, Repeat, Bookmark, BookmarkCheck, Maximize2, Share2, LineChart, Landmark, PieChart as PieChartIcon } from 'lucide-react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { shareAsset } from '@/lib/shareAsset';
import { useIsMobile } from '@/hooks/use-mobile';
import DesktopLayout from '@/components/DesktopLayout';
import { useWatchlist } from '@/hooks/useWatchlist';
import { toast } from 'sonner';
import { formatIstTick, formatIstFull } from '@/lib/chartTime';
import { isStockMarketOpen } from '@/lib/tradePriceSafety';
import { useTradingStore } from '@/stores/tradingStore';
import { fetchYahooFinanceData, isTransient, YahooCandle } from '@/lib/yahooFinance';
import { useAutoRetry } from '@/hooks/useAutoRetry';
import { withinTime } from '../../supabase/functions/_shared/withinTime';
import { useLiveStockPrice } from '@/hooks/useLivePrice';
import { useLiveCadence } from '@/hooks/useLiveCadence';
import { supabase } from '@/integrations/supabase/client';
import { getUsdToInrRate, getCachedUsdToInrRate, formatMoneyINR, getActiveCurrency } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { calcRSI, calcMACD, calcBollingerBands, calcEMA, calcSMA } from '@/lib/technicalIndicators';
import SipCreateModal from '@/components/SipCreateModal';
import StockLogo from '@/components/StockLogo';
import { useSipHoldings, useSipPlans } from '@/hooks/useSipData';
import { useSipHoldingsLive } from '@/hooks/useSipLivePrices';
import AnimatedNumber from '@/components/AnimatedNumber';
import TradeBottomSheet from '@/components/TradeBottomSheet';
import SipSellInlineButton from '@/components/SipSellInlineButton';
import AISignals from '@/components/AISignals';
import { StockDetailTabBar, type StockDetailTab } from '@/components/StockDetailTabBar';
import { StockDetailTechnicals } from '@/components/StockDetailTechnicals';
import { WatchlistExpandedCard } from '@/components/WatchlistExpandedCard';
import NativeAdSlot from '@/components/ads/NativeAdSlot';
import BannerAdSlot from '@/components/ads/BannerAdSlot';
import { DiscoverMoreStocks } from '@/components/DiscoverMore';
import { setActiveAiContext, clearActiveAiContext } from '@/lib/localAiNotifications';
import InfoButton from '@/components/InfoButton';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { useAuth } from '@/contexts/AuthContext';
import { incrementUserCounter } from '@/lib/userLocalStorage';
import { addRecentlyViewedStock, updateRecentlyViewedStock } from '@/lib/recentlyViewedStocks';
import { useOpenStock } from '@/hooks/useOpenStock';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { currentTicker, knownStock } from '@/lib/knownAsset';
import { US_STOCK_UNIVERSE } from '@/data/usStockUniverse';
import { useFeatureEnabled } from '@/lib/featureFlags';
import { syncNativeAppOpenSuppression, trackStockDetailOpenForAd } from '@/lib/adService';
import { isFreshDetailSnapshot } from '@/lib/detailCachePolicy';
import DetailPriceChart from '@/components/DetailPriceChart';
import { detailChangeReference, intradaySeconds } from '@/lib/detailTimeframes';
import {
  getCompanyProfile,
  getStockQuote,
  parseCompanyDetails,
  parseStockFundamentals,
  parseStockPriceData,
  parseStockShareholding,
  type ShareholdingQuarter,
} from '@/lib/stocks/stocksApi';


interface StockFundamentals {
  name: string;
  symbol: string;
  yahooSymbol: string;
  price: number;
  previousClose: number;
  change: number;
  changePercent: number;
  currency: string;
  exchange: string;
  candles: YahooCandle[];
  marketCap?: number;
  peRatio?: number;
  eps?: number;
  revenue?: number;
  high52w?: number;
  low52w?: number;
  sector?: string;
  industry?: string;
  volume?: number;
  avgVolume?: number;
  dividendYield?: number;
  beta?: number;
  dayHigh?: number;
  dayLow?: number;
  dayOpen?: number;
  dayPrevClose?: number;
  // Enriched company info (populated from the upstream for Indian stocks; Yahoo for US).
  about?: string;
  ceo?: string;
  managingDirector?: string;
  foundedYear?: number;
  headquarters?: string;
  website?: string;
  isin?: string;
  parentCompany?: string;
  shareholding?: ShareholdingQuarter[];
  companyLogoUrl?: string;
  dataSource?: 'upstream' | 'yahoo';
}

interface NiftyConstituent {
  symbol: string;
  name: string;
  yahoo_symbol: string;
}

type IndicatorKey = 'sma20' | 'ema12' | 'rsi' | 'macd' | 'bollinger';

const TIMEFRAMES = ['1m','3m','5m','15m','30m','45m','1H','2H','3H','4H','8H','12H','1D','1W','1M','3M','6M','1Y','5Y'] as const;
// Map UI timeframes → distinct interval/range presets in yahooFinance.ts.
// SD_* presets are tuned specifically for the stock-detail mini chart
// (intraday density on 1D/1W). Native keys fall through to the standard map.
const TF_MAP: Record<string, string> = {
  '1m':  '1m',
  '3m':  '3m',
  '5m':  '5m',
  '15m': '15m',
  '30m': '30m',
  '45m': '45m',
  '1H':  '1H',
  '2H':  '2H',
  '3H':  '3H',
  '4H':  '4H',
  '8H':  '8H',
  '12H': '12H',
  '1D':  'SD_1D',
  '1W':  'SD_1W',
  '1M':  'SD_1M',
  '3M':  'SD_3M',
  '6M':  'SD_6M',
  '1Y':  'SD_1Y',
  '5Y':  'SD_5Y',
};

const DETAIL_TO_CHART_TIMEFRAME: Record<string, string> = {
  '1m':  '1m',
  '3m':  '3m',
  '5m':  '5m',
  '15m': '15m',
  '30m': '30m',
  '45m': '45m',
  '1H':  '1H',
  '2H':  '2H',
  '3H':  '3H',
  '4H':  '4H',
  '8H':  '8H',
  '12H': '12H',
  '1D':  '5m',
  '1W':  '1W',
  '1M':  '1D',
  '3M':  '1D',
  '6M':  '1D',
  '1Y':  '1W',
  '5Y':  '1W',
};

const INDIAN_INDICES = ['^NSEI', '^BSESN', '^NSEBANK'];
const isIndianSymbol = (y?: string) => !!y && (y.endsWith('.NS') || y.endsWith('.BO') || INDIAN_INDICES.includes(y));

const NIFTY_50_SYMBOLS = [
  'ADANIENT', 'ADANIPORTS', 'APOLLOHOSP', 'ASIANPAINT', 'AXISBANK', 'BAJAJ-AUTO', 'BAJFINANCE', 'BAJAJFINSV', 'BEL', 'BHARTIARTL',
  'CIPLA', 'COALINDIA', 'DRREDDY', 'EICHERMOT', 'ETERNAL', 'GRASIM', 'HCLTECH', 'HDFCBANK', 'HDFCLIFE', 'HEROMOTOCO',
  'HINDALCO', 'HINDUNILVR', 'ICICIBANK', 'INDUSINDBK', 'INFY', 'ITC', 'JIOFIN', 'JSWSTEEL', 'KOTAKBANK', 'LT',
  'M&M', 'MARUTI', 'NESTLEIND', 'NTPC', 'ONGC', 'POWERGRID', 'RELIANCE', 'SBILIFE', 'SHRIRAMFIN', 'SBIN',
  'SUNPHARMA', 'TATACONSUM', 'TATAMOTORS', 'TATASTEEL', 'TCS', 'TECHM', 'TITAN', 'TRENT', 'ULTRACEMCO', 'WIPRO',
] as const;

const NIFTY_50_INDEX_SYMBOLS = new Set(['^NSEI', 'NSEI', 'NIFTY 50', 'NIFTY_50']);
const METAL_SYMBOLS = new Set(['GC=F', 'SI=F', 'PA=F', 'PL=F']);
const UNTRADEABLE_SYMBOLS = new Set([
  '^NSEI', 'NSEI', 'NIFTY 50', 'NIFTY_50', 'NIFTY50',
  '^BSESN', 'BSESN', 'SENSEX',
  '^NSEBANK', 'NSEBANK', 'BANK NIFTY', 'BANKNIFTY',
  'SI=F', 'PA=F', 'PL=F',
]);
const OUNCE_TO_GRAM = 31.1034768;
const isUntradeable = (sym?: string, yahooSym?: string) => {
  const norm = (s?: string) => (s || '').toUpperCase().trim();
  return UNTRADEABLE_SYMBOLS.has(norm(sym)) || UNTRADEABLE_SYMBOLS.has(norm(yahooSym)) || norm(sym).startsWith('^') || norm(yahooSym).startsWith('^');
};

function formatLargeNumber(n: number) {
  // n is stored in INR (app's internal unit). Convert to active currency for display.
  if (getActiveCurrency() === 'USD') {
    // Use formatCompactINR's converter implicitly via formatMoneyINR for small;
    // for large numbers use US abbreviations (K/M/B/T).
    const rate = getCachedUsdToInrRate();
    const v = n / rate;
    if (v >= 1e12) return `$${(v / 1e12).toFixed(2)}T`;
    if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
    if (v >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
    if (v >= 1e3) return `$${(v / 1e3).toFixed(2)}K`;
    return `$${v.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  }
  if (n >= 1e12) return `₹${(n / 1e12).toFixed(2)}T`;
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)}Cr`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(2)}L`;
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

/* ─── Candlestick Chart Component ─── */
function StockChart({ candles, timeframe, onTimeframeChange, onOpenFullChart, yahooSymbol, marketRegion, loading, error, livePrice, onRetry }: {
  candles: YahooCandle[];
  timeframe: string;
  onTimeframeChange: (tf: string) => void;
  onOpenFullChart: () => void;
  yahooSymbol: string;
  marketRegion: 'IN' | 'US';
  loading: boolean; error: string | null;
  livePrice: number;
  onRetry: () => void;
}) {
  const [chartMode, setChartMode] = useState<'candle' | 'line'>('line');
  const [chartMenuOpen, setChartMenuOpen] = useState(false);
  const activeCcy = useActiveCurrency();
  const priceSym = activeCcy === 'USD' ? '$' : '₹';
  const fxRate = getCachedUsdToInrRate();

  return (
    <div className="mx-4 mb-4 rounded-2xl bg-card/40 overflow-hidden">
      {/* Timeframe strip */}
      <div className="flex items-center justify-between px-3 pt-3 pb-2">
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto scrollbar-thin pr-2">
          {TIMEFRAMES.map(tf => (
            <button
              key={tf}
              onClick={() => onTimeframeChange(tf)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-all border ${
                timeframe === tf
                  ? 'bg-primary/40 backdrop-blur-md border-primary/60 text-primary shadow-[inset_0_1px_0_hsl(0_0%_100%/0.14)]'
                  : 'border-transparent text-muted-foreground/60 hover:bg-muted/20'
              }`}
            >
              {tf}
            </button>
          ))}
        </div>
        <div className="flex flex-shrink-0 items-center gap-1">
          {/* Combined chart-type dropdown */}
          <div className="relative">
            <button
              onClick={() => setChartMenuOpen(o => !o)}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10px] font-semibold bg-muted/20 text-foreground/80 hover:bg-muted/30 transition-all"
              aria-label="Chart type"
            >
              {chartMode === 'line' ? <Activity className="w-3 h-3" /> : <CandlestickChart className="w-3 h-3" />}
              <span className="capitalize">{chartMode}</span>
              <ChevronDown className={`w-3 h-3 transition-transform ${chartMenuOpen ? 'rotate-180' : ''}`} />
            </button>
            {chartMenuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setChartMenuOpen(false)} />
                <div className="absolute right-0 mt-1 z-50 min-w-[120px] rounded-lg border border-border/40 bg-card shadow-xl overflow-hidden">
                  {(['line', 'candle'] as const).map(mode => (
                    <button
                      key={mode}
                      onClick={() => { setChartMode(mode); setChartMenuOpen(false); }}
                      className={`flex items-center gap-2 w-full px-3 py-2 text-[11px] font-semibold transition-colors ${
                        chartMode === mode ? 'bg-primary/15 text-primary' : 'text-foreground/70 hover:bg-muted/30'
                      }`}
                    >
                      {mode === 'line' ? <Activity className="w-3 h-3" /> : <CandlestickChart className="w-3 h-3" />}
                      {mode === 'line' ? 'Line' : 'Candles'}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={onOpenFullChart}
            className="h-8 w-8 flex-shrink-0 rounded-lg flex items-center justify-center text-muted-foreground/70 hover:bg-muted/20 hover:text-foreground active:scale-95 transition-all"
            title="Open full chart"
            aria-label="Open full chart"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Chart canvas */}
      <DetailPriceChart candles={candles} context={`${yahooSymbol}:${timeframe}`} mode={chartMode}
        multiplier={activeCcy === 'USD' ? 1 / fxRate : 1} currencySymbol={priceSym}
        intraday={intradaySeconds(timeframe) !== null || timeframe === '1D'} loading={loading} error={error}
        livePrice={timeframe === '1D' || intradaySeconds(timeframe) ? livePrice : undefined}
        sessionSeconds={timeframe === '1D' ? (marketRegion === 'IN' ? 22500 : 23400) : undefined}
        bucketSeconds={timeframe === '1D' ? 300 : intradaySeconds(timeframe) ?? undefined}
        stockRegion={isIndianSymbol(yahooSymbol) ? 'IN' : 'US'} onRetry={onRetry} />
    </div>
  );
}

// Module-scoped SWR cache — survives route changes so reopening a stock
// instantly paints last-known price + chart, with no skeleton flash on
// Android WebView. Background revalidation still runs.
const detailCache = new Map<string, { data: StockFundamentals; candles: YahooCandle[]; ts: number }>();
const DETAIL_KEY = (symbol: string, tf: string) => `detail:${symbol}:${tf}`;
const DETAIL_TTL_MAX = 15 * 60_000; // never seed from anything older than 15 min

const makeGuidedTourSeed = (routeSymbol: string): { data: StockFundamentals; candles: YahooCandle[]; ts: number } => {
  const now = Math.floor(Date.now() / 1000);
  const start = now - 48 * 300;
  const candles = Array.from({ length: 48 }, (_, i) => {
    const wave = Math.sin(i / 5) * 18;
    const close = 2860 + wave + i * 0.8;
    return { time: start + i * 300, open: close - 4, high: close + 10, low: close - 12, close, volume: 900000 + i * 2500 };
  });
  const last = candles[candles.length - 1];
  const first = candles[0];
  const symbol = decodeURIComponent(routeSymbol || 'RELIANCE.NS').replace(/\.NS$/i, '');
  const data: StockFundamentals = {
    name: 'Reliance Industries',
    symbol,
    yahooSymbol: `${symbol}.NS`,
    price: last.close,
    previousClose: first.open,
    change: last.close - first.open,
    changePercent: ((last.close - first.open) / first.open) * 100,
    currency: 'INR',
    exchange: 'NSE',
    candles,
    volume: last.volume,
    avgVolume: 1200000,
    dayHigh: Math.max(...candles.map((c) => c.high)),
    dayLow: Math.min(...candles.map((c) => c.low)),
  };
  return { data, candles, ts: Date.now() };
};

export default function StockDetailPage() {
  const { symbol: routeSymbol } = useParams<{ symbol: string }>();
  // Alerts link with the exchange ending (TCS.NS). Watchlist, positions and recents know the stock as TCS,
  // so keeping the ending showed it as a second, unsaved stock.
  const symbol = routeSymbol?.replace(/\.NS$/i, '');
  const linkedAsIndian = symbol !== routeSymbol;
  const navigate = useNavigate();
  // Similar Stocks / related lists must use the SAME open-stock flow as the
  // rest of the app (recently viewed + configured ad logic + navigation).
  const openStockFlow = useOpenStock();
  const location = useLocation();
  const isMobile = useIsMobile();
  const isGuidedTourStep = (location.state as { guidedTourStep?: number } | null)?.guidedTourStep === 3;
  // Fire a probability-gated interstitial when a stock detail page opens.
  useEffect(() => {
    if (!symbol || isGuidedTourStep) return;
    syncNativeAppOpenSuppression().catch(() => {});
    const t = setTimeout(() => { trackStockDetailOpenForAd(symbol); }, 400);
    return () => {
      clearTimeout(t);
      syncNativeAppOpenSuppression().catch(() => {});
    };
  }, [symbol, isGuidedTourStep]);

  // Seed from cache synchronously so first paint already has the chart + price.
  const seed = useMemo(() => {
    if (!symbol) return null;
    const c = detailCache.get(DETAIL_KEY(symbol, '1D'));
    if (!c) return isGuidedTourStep ? makeGuidedTourSeed(symbol) : null;
    if (Date.now() - c.ts > DETAIL_TTL_MAX) return isGuidedTourStep ? makeGuidedTourSeed(symbol) : null;
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, isGuidedTourStep]);
  const [data, setData] = useState<StockFundamentals | null>(seed?.data ?? null);
  const [loading, setLoading] = useState(!seed);

  const hasLoadedRef = useRef(!!seed);
  const [sipOpen, setSipOpen] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('openSip') === '1') {
      setSipOpen(true);
    }
  }, [location.search]);
  const [tradeSheet, setTradeSheet] = useState<{ open: boolean; side: 'buy' | 'sell' }>({ open: false, side: 'buy' });
  const [usdToInr, setUsdToInr] = useState(85.5);
  const [chartTf, setChartTf] = useState('1D');
  const [chartCandles, setChartCandles] = useState<YahooCandle[]>(seed?.candles ?? []);
  const [chartLoading, setChartLoading] = useState(false);
  const fetchRevision = useRef(0);
  const dataRef = useRef(data);
  dataRef.current = data;
  const [periodReference, setPeriodReference] = useState<number | null>(null);
  // Default to AI Insights on every fresh open of a stock. Within the same
  // page mount the user's choice persists (component state) but we do NOT
  // persist across mounts / re-opens (per spec).
  const initialTabFromQuery = (() => {
    if (typeof window === 'undefined') return null;
    const p = new URLSearchParams(location.search);
    const t = p.get('tab');
    return t === 'overview' || t === 'technicals' || t === 'ai' ? t : null;
  })();
  const [activeTab, setActiveTab] = useState<string>(initialTabFromQuery || 'ai');
  // Reset to AI Insights whenever the symbol changes (a fresh stock open).
  useEffect(() => {
    setActiveTab(initialTabFromQuery || 'ai');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol]);
  // Track "am I currently viewing the AI tab of this stock?" so background AI
  // jobs know whether to fire a local notification when they complete.
  useEffect(() => {
    if (!symbol) return;
    setActiveAiContext({ assetType: 'stock', symbol, tab: activeTab });
    return () => { clearActiveAiContext(); };
  }, [symbol, activeTab]);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const livePriceRef = useRef<number | null>(null);
  // Reference price for the currently selected timeframe. Null => use the daily
  // previous close (1D + intraday). Set => period start price (1W…5Y).
  const periodRefRef = useRef<number | null>(null);
  const [niftyConstituents, setNiftyConstituents] = useState<NiftyConstituent[]>([]);
  const { marketRegion, setSelectedSymbol, setMarketRegion, watchlist, positions } = useTradingStore(useShallow((s) => ({ marketRegion: s.marketRegion, setSelectedSymbol: s.setSelectedSymbol, setMarketRegion: s.setMarketRegion, watchlist: s.watchlist, positions: s.positions })));
  // Name, logo, last price and order buttons do not wait for the server.
  const known = useMemo(() => knownStock(symbol || '', marketRegion, linkedAsIndian), [symbol, marketRegion, linkedAsIndian]);
  useActiveCurrency(); // re-render fundamentals/grid when display currency (INR/USD) changes
  const isInWatchlist = useMemo(() => watchlist.some(w => w.symbol === symbol), [watchlist, symbol]);
  const [watchlistBusy, setWatchlistBusy] = useState(false);
  const { user } = useAuth();
  const { awardXP: awardPageXP, unlockAchievement, trackFeatureUse } = useGamificationContext();
  const viewTrackedRef = useRef(false);
  const fundamentalsTrackedRef = useRef(false);
  const { holdings: sipHoldings = [] } = useSipHoldingsLive();
  const { data: sipPlans } = useSipPlans();
  const currentHolding = sipHoldings.find(h => h.symbol === symbol || h.symbol === data?.symbol || h.symbol === data?.yahooSymbol);
  const currentPosition = positions.find(p => p.symbol === symbol || p.symbol === data?.symbol || p.symbol === data?.yahooSymbol);
  const activeSipCount = sipPlans?.filter(p => p.symbol === symbol && p.status === 'active').length ?? 0;
  const fundamentalsRef = useRef<HTMLDivElement>(null);
  const usMarketEnabled = useFeatureEnabled('us_market_enabled');

  // Subscribe to centralized live-market store at the PAGE level so the
  // header price/change reflect ticks even before the chart mounts. Merge
  // live values into `data` so all consumers on this page see fresh numbers.
  const cadence = useLiveCadence();
  const pageLiveMeta = useMemo(
    () => data?.yahooSymbol
      ? {
          yahooSymbol: data.yahooSymbol,
          region: (isIndianSymbol(data.yahooSymbol) ? 'IN' : 'US') as 'IN' | 'US',
          symbolIsYahoo: data.yahooSymbol.includes('.') || data.yahooSymbol.startsWith('^'),
          // Plan-aware: pro/trader → 1 s focus cadence, free → 5 s.
          refreshMs: cadence.detail,
        }
      : undefined,
    [data?.yahooSymbol, cadence.detail],
  );
  const pageLiveQuote = useLiveStockPrice(data?.yahooSymbol, pageLiveMeta);
  useEffect(() => {
    if (!pageLiveQuote || !pageLiveQuote.price) return;
    setData(prev => {
      if (!prev) return prev;
      const isMetal = METAL_SYMBOLS.has(prev.yahooSymbol?.toUpperCase());
      const isIndian = isIndianSymbol(prev.yahooSymbol);
      const convRate = isMetal ? usdToInr / OUNCE_TO_GRAM : (isIndian ? 1 : usdToInr);
      const price = pageLiveQuote.price * convRate;
      // On period timeframes (1W…5Y) the reference stays the period-start price,
      // otherwise a live tick would silently reset the % back to today's change.
      const ref = periodRefRef.current ??
        (pageLiveQuote.prevClose ? pageLiveQuote.prevClose * convRate : prev.previousClose);
      const change = ref ? price - ref : prev.change;
      const changePercent = ref ? ((price - ref) / ref) * 100 : prev.changePercent;
      if (Math.abs((prev.price ?? 0) - price) < 1e-6) return prev;
      livePriceRef.current = price;
      return { ...prev, price, previousClose: ref, change, changePercent };
    });
  }, [pageLiveQuote?.price, pageLiveQuote?.prevClose, usdToInr]);


  const { toggle: toggleInList } = useWatchlist('stock');
  const toggleWatchlist = useCallback(async () => {
    if (!symbol || watchlistBusy) return;
    setWatchlistBusy(true);
    try {
      const result = await toggleInList(symbol);
      if (result === 'removed') toast.success(`${symbol} removed from watchlist`);
      if (result === 'added') {
        const nextWatchlistCount = watchlist.length + 1;
        awardPageXP('WATCHLIST_ADD').catch(() => {});
        if (nextWatchlistCount >= 5) unlockAchievement('watchlist_5').catch(() => {});
        if (nextWatchlistCount >= 15) unlockAchievement('watchlist_15').catch(() => {});
        toast.success(`${symbol} added to watchlist`);
      }
    } catch (e) {
      toast.error('Failed to update watchlist');
    } finally {
      setWatchlistBusy(false);
    }
  }, [symbol, watchlist.length, toggleInList, watchlistBusy, awardPageXP, unlockAchievement]);

  const openFullChart = useCallback(() => {
    if (!data) return;
    const chartRegion: 'IN' | 'US' = isIndianSymbol(data.yahooSymbol) ? 'IN' : 'US';
    navigate('/charts', { state: { mode: 'stocks', symbol: data.symbol, yahooSymbol: data.yahooSymbol, region: chartRegion, timeframe: DETAIL_TO_CHART_TIMEFRAME[chartTf], fullscreen: true } });
  }, [chartTf, data, navigate]);

  // Sync symbol to trading store so AISignals picks it up
  useEffect(() => {
    if (symbol) {
      setSelectedSymbol(symbol);
    }
  }, [symbol, setSelectedSymbol]);

  const fetchData = useCallback(async (tf: string = '1D') => {
    if (!symbol) return;
    const revision = ++fetchRevision.current;
    const cached = detailCache.get(DETAIL_KEY(symbol, tf));
    if (cached && !NIFTY_50_INDEX_SYMBOLS.has(cached.data.yahooSymbol.toUpperCase()) && isFreshDetailSnapshot(cached.ts)) {
      if (!isIndianSymbol(cached.data.yahooSymbol) && !METAL_SYMBOLS.has(cached.data.yahooSymbol.toUpperCase()) && !usMarketEnabled) {
        setFetchError('US Market Access is currently disabled.');
        setData(null);
        setLoading(false);
        return;
      }
      setData(cached.data);
      setChartCandles(cached.candles);
      setUsdToInr(getCachedUsdToInrRate());
      livePriceRef.current = cached.data.price;
      periodRefRef.current = detailChangeReference(cached.candles, tf, cached.data.previousClose);
      setPeriodReference(periodRefRef.current);
      setChartLoading(false);
      setLoading(false);
      setChartLoading(false);
      hasLoadedRef.current = true;
      return;
    }
    setChartLoading(true);
    if (!hasLoadedRef.current) setLoading(true);
    setFetchError(null);

    try {
      const decodedRouteSymbol = decodeURIComponent(symbol).trim();
      const normalizedSymbol = decodedRouteSymbol
        .replace(/^M_MFIN(?=\.|$)/i, 'M&MFIN')
        .replace(/^M_M(?=\.|$)/i, 'M&M');
      const isNifty50Page = NIFTY_50_INDEX_SYMBOLS.has(normalizedSymbol.toUpperCase());
      const candidateSymbols = Array.from(new Set([
        normalizedSymbol,
        decodedRouteSymbol,
        normalizedSymbol.replace(/-/g, '.'),
        normalizedSymbol.replace(/\./g, '-'),
        normalizedSymbol.replace(/&/g, '_'),
      ].filter(Boolean)));

      const existing = dataRef.current;
      // Once resolved, a timeframe switch needs history only, not metadata/FX.
      const reuse = existing && (existing.symbol === normalizedSymbol || existing.yahooSymbol === normalizedSymbol || existing.symbol === symbol);
      const listed = knownStock(symbol, marketRegion, linkedAsIndian);
      const inferredYahoo = listed.yahooSymbol;
      const prefetchRegion: 'IN' | 'US' = isIndianSymbol(inferredYahoo) ? 'IN' : 'US';
      const earlyHistory = !reuse && listed.sure && (prefetchRegion === 'IN' || usMarketEnabled || METAL_SYMBOLS.has(inferredYahoo))
        ? fetchYahooFinanceData(inferredYahoo, TF_MAP[tf] || 'SD_1D', false, prefetchRegion, false, true) : null;
      // Attach rejection immediately while metadata is still being read.
      earlyHistory?.catch(() => {});
      // Name and key figures are extras: a slow database must not hold up price and chart.
      const rowRequest = reuse ? null : Promise.resolve(supabase
        .from('watchlist_stocks')
        .select('symbol, name, yahoo_symbol, stock_type, pe_ratio, market_cap, eps, revenue, dividend_yield, fundamentals_status, fundamentals_checked_at, fundamentals_source_symbol')
        .in('symbol', candidateSymbols).maybeSingle());
      const [stockRowRes, rate] = await Promise.all([
        // The device knows this stock already: the row adds key figures and is merged when it comes.
        rowRequest ? withinTime(rowRequest, listed.sure ? 0 : 2500, { data: null }) : Promise.resolve({ data: { ...existing!, yahoo_symbol: existing!.yahooSymbol } }),
        reuse || (listed.sure && prefetchRegion === 'IN') ? Promise.resolve(getCachedUsdToInrRate()) : getUsdToInrRate(),
      ]);
      if (revision !== fetchRevision.current) return;

      // The companies of the index stand below the chart, so the chart does not wait for them.
      if (!isNifty50Page) setNiftyConstituents([]);
      else if (!reuse) void withinTime(supabase.from('watchlist_stocks').select('symbol, name, yahoo_symbol')
        .in('symbol', [...NIFTY_50_SYMBOLS]).eq('is_active', true), 6000, { data: null }).then(({ data: rows }) => {
        if (revision !== fetchRevision.current || !rows) return;
        setNiftyConstituents([...(rows as NiftyConstituent[])].sort((a, b) => NIFTY_50_SYMBOLS.indexOf(a.symbol as any) - NIFTY_50_SYMBOLS.indexOf(b.symbol as any)));
      }, () => {});

      const stockRow = stockRowRes.data as any;
      const isMetal = METAL_SYMBOLS.has(normalizedSymbol.toUpperCase());
      let rawYahooSym = isMetal
        ? normalizedSymbol.toUpperCase()
        : stockRow?.yahoo_symbol || (listed.sure ? listed.yahooSymbol : normalizedSymbol.includes('.') || normalizedSymbol.startsWith('^') ? normalizedSymbol : (marketRegion === 'US' && !linkedAsIndian ? normalizedSymbol : `${normalizedSymbol}.NS`));
      let yahooSym = currentTicker(rawYahooSym);
      const displaySymbol = stockRow?.symbol || normalizedSymbol;
      let name = displayStockSymbol(yahooSym, stockRow?.name || listed.name);
      let resolvedRegion: 'IN' | 'US' = isMetal ? 'US' : (isIndianSymbol(yahooSym) ? 'IN' : 'US');
      if (resolvedRegion === 'US' && !isMetal && !usMarketEnabled) {
        setFetchError('US Market Access is currently disabled.');
        setData(null);
        setLoading(false);
        return;
      }

      // Now fetch chart data with the *correct* yahoo symbol + region.
      // Always fetch an intraday snapshot in parallel so we can show today's high/low,
      // regardless of which UI timeframe the user picked.
      const fetchPair = async (sym: string, region: 'IN' | 'US') => {
        const chart = earlyHistory && sym === inferredYahoo ? await earlyHistory
          : await fetchYahooFinanceData(sym, TF_MAP[tf] || 'SD_1D', false, region, false, true);
        return [chart, null] as const;
      };
      let chartData: Awaited<ReturnType<typeof fetchYahooFinanceData>>;
      let intradayData: Awaited<ReturnType<typeof fetchYahooFinanceData>> | null;
      try {
        [chartData, intradayData] = await fetchPair(yahooSym, resolvedRegion);
      } catch (primaryErr) {
        // Fallback: when stock isn't in our `watchlist_stocks` table the code
        // above blindly appends `.NS` for IN-region users — that 404s for US
        // tickers like MU, NVDA, etc. Retry as a plain US symbol before giving up.
        const canRetryAsUs = !isMetal && !stockRow?.yahoo_symbol && !listed.sure &&
          !normalizedSymbol.includes('.') && !normalizedSymbol.startsWith('^') &&
          usMarketEnabled && !linkedAsIndian && resolvedRegion === 'IN';
        if (!canRetryAsUs) throw primaryErr;
        const usSym = normalizedSymbol.toUpperCase();
        [chartData, intradayData] = await fetchPair(usSym, 'US');
        yahooSym = usSym;
        rawYahooSym = usSym;
        resolvedRegion = 'US';
        const usEntry = US_STOCK_UNIVERSE.find((s) => s.symbol === usSym);
        name = displayStockSymbol(usSym, usEntry?.name || stockRow?.name || displaySymbol);
      }


      if (revision !== fetchRevision.current) return;
      setUsdToInr(rate);

      const isIndian = isIndianSymbol(yahooSym);
      const convRate = isMetal ? rate / OUNCE_TO_GRAM : (isIndian ? 1 : rate);
      const rawPrice = chartData.regularMarketPrice || 0;
      // On timeframe changes, keep the existing live price to avoid flickering
      // due to slight differences in Yahoo's regularMarketPrice across queries
      const freshPrice = rawPrice * convRate;
      const price = (hasLoadedRef.current && livePriceRef.current) ? livePriceRef.current : freshPrice;
      if (!hasLoadedRef.current) livePriceRef.current = freshPrice;
      const prevClose = chartData.previousClose || rawPrice;
      const prevCloseFinal = prevClose * convRate;

      const rawCandles = chartData.candles || [];
      // Convert candles to INR for US stocks so chart values match header price
      const candles = isIndian && !isMetal ? rawCandles : rawCandles.map(c => ({
        ...c,
        open: c.open * convRate,
        high: c.high * convRate,
        low: c.low * convRate,
        close: c.close * convRate,
      }));
      setChartCandles(candles);

      // Compute change relative to the timeframe:
      // 1D + intraday intervals → current price vs previous close (daily change)
      // 1W/1M/3M/6M/1Y/5Y → current price vs the close at the start of that period,
      // which is how market data providers report period returns.
      const refPrice = detailChangeReference(candles, tf, prevCloseFinal) ?? prevCloseFinal;
      periodRefRef.current = refPrice;
      setPeriodReference(refPrice);
      const change = price - refPrice;
      const changePct = refPrice > 0 ? (change / refPrice) * 100 : 0;

      const highs = candles.map(c => c.high);
      const lows = candles.map(c => c.low);
      const volumes = candles.map(c => c.volume);
      const candleHigh = highs.length ? Math.max(...highs) : undefined;
      const candleLow = lows.length ? Math.min(...lows) : undefined;
      const latestVolume = volumes.length ? volumes[volumes.length - 1] : undefined;
      const avgVol = volumes.length ? Math.round(volumes.reduce((s, v) => s + v, 0) / volumes.length) : undefined;

      // ─── Today's intraday high / low ───
      // For tf==='1D' candles are already INR-converted; for other TFs intradayData is raw
      const intradayRaw = (tf === '1D' ? candles : intradayData?.candles) || [];
      let dayHigh: number | undefined;
      let dayLow: number | undefined;
      if (intradayRaw.length) {
        const lastTs = intradayRaw[intradayRaw.length - 1].time * 1000;
        const lastDate = new Date(lastTs);
        const sameDay = intradayRaw.filter((c) => {
          const d = new Date(c.time * 1000);
          return (
            d.getFullYear() === lastDate.getFullYear() &&
            d.getMonth() === lastDate.getMonth() &&
            d.getDate() === lastDate.getDate()
          );
        });
        if (sameDay.length) {
          const rawHigh = Math.max(...sameDay.map((c) => c.high));
          const rawLow = Math.min(...sameDay.map((c) => c.low));
          // tf==='1D' candles already converted; intradayData candles are raw
          const intradayRate = tf === '1D' ? 1 : convRate;
          dayHigh = rawHigh * intradayRate;
          dayLow = rawLow * intradayRate;
        }
      }

      // 2) Render the page IMMEDIATELY with chart + price + fallback fundamentals.
      // This unblocks the UI (header, chart, fixed buttons) from the slow fundamentals call.
      const baseData: StockFundamentals = {
        ...(reuse ? existing : {}),
        name, symbol: displaySymbol, yahooSymbol: yahooSym, price, previousClose: refPrice,
        change, changePercent: changePct, currency: 'INR',
        // Yahoo calls the National Stock Exchange "NSI".
        exchange: (isIndian && !isMetal ? listed.exchange : chartData.exchangeName) || (isIndian ? 'NSE' : 'NASDAQ'),
        candles,
        marketCap: stockRow?.market_cap != null ? Number(stockRow.market_cap) * convRate : existing?.marketCap,
        peRatio: stockRow?.pe_ratio != null ? Number(stockRow.pe_ratio) : existing?.peRatio,
        eps: stockRow?.eps != null ? Number(stockRow.eps) * convRate : existing?.eps,
        revenue: stockRow?.revenue != null ? Number(stockRow.revenue) * convRate : existing?.revenue,
        dividendYield: stockRow?.dividend_yield != null ? Number(stockRow.dividend_yield) : existing?.dividendYield,
        high52w: existing?.high52w ?? candleHigh,
        low52w: existing?.low52w ?? candleLow,
        volume: latestVolume,
        avgVolume: avgVol,
        dayHigh: dayHigh ?? existing?.dayHigh,
        dayLow: dayLow ?? existing?.dayLow,
      };
      setData(baseData);
      setLoading(false);
      setChartLoading(false);
      hasLoadedRef.current = true;
      if (!stockRow) void rowRequest?.then(({ data: late }) => {
        if (!late || revision !== fetchRevision.current) return;
        // Only fills what is still empty: newer figures may have arrived in the meantime.
        const figure = (value: unknown, factor = 1) => (value == null ? undefined : Number(value) * factor);
        setData(prev => (prev && prev.yahooSymbol === yahooSym ? {
          ...prev,
          name: prev.name === name && late.name ? displayStockSymbol(yahooSym, late.name) : prev.name,
          marketCap: prev.marketCap ?? figure(late.market_cap, convRate),
          peRatio: prev.peRatio ?? figure(late.pe_ratio),
          eps: prev.eps ?? figure(late.eps, convRate),
          revenue: prev.revenue ?? figure(late.revenue, convRate),
          dividendYield: prev.dividendYield ?? figure(late.dividend_yield),
        } : prev));
      }, () => {});

      // the upstream overlay for Indian cash-segment stocks: the APK uses the upstream for the
      // live LTP + company header, so swap them in whenever the upstream can serve it.
      // Non-blocking; Yahoo stays the fallback if the upstream returns null.
      if (isIndian && !isMetal && !normalizedSymbol.startsWith('^')) {
        const apiSymbol = normalizedSymbol.replace(/\.(NS|BO)$/i, '').toUpperCase();
        void (async () => {
          const [quote, company] = await Promise.all([
            getStockQuote(apiSymbol, 'NSE').catch(() => null),
            getCompanyProfile({ ticker: apiSymbol }).catch(() => null),
          ]);
          if (revision !== fetchRevision.current) return;
          if (!quote && !company) return;
          setData(prev => {
            if (!prev || prev.yahooSymbol !== yahooSym) return prev;
            const next: StockFundamentals = { ...prev };
            if (quote?.ltp && quote.ltp > 0) {
              next.price = quote.ltp;
              livePriceRef.current = quote.ltp;
              const ref = periodRefRef.current || quote.close || prev.previousClose;
              if (ref > 0) {
                next.change = quote.ltp - ref;
                next.changePercent = ((quote.ltp - ref) / ref) * 100;
              }
              if (quote.high != null && quote.high > 0) next.dayHigh = quote.high;
              if (quote.low != null && quote.low > 0) next.dayLow = quote.low;
              if (quote.volume != null && quote.volume > 0) next.volume = quote.volume;
              next.dataSource = 'upstream';
            }
            if (company?.header) {
              next.name = company.header.displayName || prev.name;
              next.exchange = company.header.isNseTradable ? 'NSE' : (company.header.isBseTradable ? 'BSE' : prev.exchange);
              if (company.header.industryName) {
                next.industry = company.header.industryName;
                next.sector = company.header.industryName;
              }
              if (company.header.isin) next.isin = company.header.isin;
              if (company.header.logoUrl) next.companyLogoUrl = company.header.logoUrl;

              const raw = company.raw as Record<string, unknown>;
              const funds = parseStockFundamentals(raw);
              const byShort: Record<string, string> = {};
              for (const f of funds) byShort[f.shortName] = f.value;
              const parseNum = (s?: string | null): number | null => {
                if (!s) return null;
                // "₹18,57,476Cr" → 1.857476e13 ; "19.43" → 19.43 ; "8.69%" → 8.69
                const txt = s.replace(/[₹,%]/g, '').trim();
                const mult = /Cr\b/i.test(txt) ? 1e7 : /Lac\b|Lakh\b/i.test(txt) ? 1e5 : 1;
                const n = Number(txt.replace(/(Cr|Lac|Lakh)/i, '').trim());
                return Number.isFinite(n) ? n * mult : null;
              };
              const mcap = parseNum(byShort['Mkt Cap']);        if (mcap) next.marketCap = mcap;
              const pe   = parseNum(byShort['P/E Ratio(TTM)']); if (pe && pe > 0) next.peRatio = pe;
              const eps  = parseNum(byShort['EPS(TTM)']);       if (eps && eps > 0) next.eps = eps;
              // the upstream gives "0.44%" (percent); the app's display convention is the
              // fraction form (Yahoo's 0.0044), so divide by 100 to stay consistent.
              const dy   = parseNum(byShort['Div Yield']);      if (dy !== null && dy >= 0) next.dividendYield = dy / 100;

              // 52-week range from the upstream typed priceData.
              const pd = parseStockPriceData(raw, company.header.isNseTradable ? 'NSE' : 'BSE');
              if (pd.yearHighPrice) next.high52w = pd.yearHighPrice;
              if (pd.yearLowPrice)  next.low52w  = pd.yearLowPrice;

              // Company details — About / CEO / HQ / Founded / Website.
              const det = parseCompanyDetails(raw);
              if (det.businessSummary) next.about = det.businessSummary;
              if (det.ceo) next.ceo = det.ceo;
              if (det.managingDirector) next.managingDirector = det.managingDirector;
              if (det.headquarters) next.headquarters = det.headquarters;
              if (det.foundedYear) next.foundedYear = det.foundedYear;
              if (det.websiteUrl) next.website = det.websiteUrl;
              if (det.parentCompany) next.parentCompany = det.parentCompany;

              // Shareholding history (newest-first).
              const sh = parseStockShareholding(raw);
              if (sh.length) next.shareholding = sh;

              next.dataSource = 'upstream';
            }
            return next;
          });
        })();
      }

      // Write through to module cache so the next visit paints instantly.
      detailCache.set(DETAIL_KEY(displaySymbol, tf), { data: baseData, candles, ts: Date.now() });
      detailCache.set(DETAIL_KEY(symbol, tf), { data: baseData, candles, ts: Date.now() });
      if (detailCache.size > 48) {
        const oldest = detailCache.keys().next().value;
        if (oldest !== undefined) detailCache.delete(oldest);
      }
      addRecentlyViewedStock({ symbol: displaySymbol, name, price, changePercent: changePct, volume: latestVolume });


      // 3) Enrich with fundamentals in the background (non-blocking).
      //    When the upstream already supplied the values for an Indian stock we keep
      //    the upstream — Yahoo stays a fallback for US stocks and for fields the upstream
      //    does not expose (beta, revenue, avgVolume).
      if (tf === '1D') supabase.functions
        .invoke('yahoo-finance-fundamentals', { body: { symbol: yahooSym } })
        .then(({ data: fundData }) => {
          if (!fundData || fundData.error) return;
          setData(prev => {
            if (!prev || prev.yahooSymbol !== yahooSym) return prev;
            const keepUpstream = prev.dataSource === 'upstream';
            const pick = <T,>(upstreamValue: T | undefined, yahooValue: T | undefined): T | undefined =>
              keepUpstream && upstreamValue != null ? upstreamValue : (yahooValue ?? upstreamValue);
            const enriched = {
              ...prev,
              marketCap: pick(prev.marketCap, fundData.marketCap != null ? fundData.marketCap * convRate : undefined),
              peRatio: pick(prev.peRatio, fundData.peRatio ?? undefined),
              eps: pick(prev.eps, fundData.eps != null ? fundData.eps * convRate : undefined),
              revenue: pick(prev.revenue, fundData.revenue != null ? fundData.revenue * convRate : undefined),
              high52w: pick(prev.high52w, fundData.high52w ? fundData.high52w * convRate : undefined),
              low52w: pick(prev.low52w, fundData.low52w ? fundData.low52w * convRate : undefined),
              sector: pick(prev.sector, fundData.sector || undefined),
              industry: pick(prev.industry, fundData.industry || undefined),
              volume: pick(prev.volume, fundData.volume ?? undefined),
              avgVolume: fundData.avgVolume ?? prev.avgVolume,
              dividendYield: pick(prev.dividendYield, fundData.dividendYield ?? undefined),
              beta: fundData.beta ?? prev.beta,
              // Company-level info from Yahoo's assetProfile — keep the upstream values when present.
              about: pick(prev.about, typeof fundData.about === 'string' ? fundData.about : undefined),
              ceo: pick(prev.ceo, typeof fundData.ceo === 'string' ? fundData.ceo : undefined),
              headquarters: pick(prev.headquarters, typeof fundData.headquarters === 'string' ? fundData.headquarters : undefined),
              website: pick(prev.website, typeof fundData.website === 'string' ? fundData.website : undefined),
            };
            updateRecentlyViewedStock({
              symbol: enriched.symbol,
              name: enriched.name,
              price: enriched.price,
              changePercent: enriched.changePercent,
              sector: enriched.sector,
              volume: enriched.volume,
            });
            // Enrichment belongs to this symbol/timeframe, not a later navigation.
            const cached = detailCache.get(DETAIL_KEY(symbol, tf));
            if (cached?.data.yahooSymbol === yahooSym) {
              const entry = { ...cached, data: enriched };
              detailCache.set(DETAIL_KEY(symbol, tf), entry);
              detailCache.set(DETAIL_KEY(displaySymbol, tf), entry);
            }
            return enriched;
          });
        })
        .catch(e => console.warn('Fundamentals API failed', e));
    } catch (e) {
      if (revision !== fetchRevision.current) return;
      setChartLoading(false);
      console.error('Failed to load stock data', e);
      setFetchError(e instanceof Error ? e.message : 'Stock data unavailable');
      setLoading(false);
    }
  }, [symbol, linkedAsIndian, marketRegion, usMarketEnabled]);

  useEffect(() => {
    if (isGuidedTourStep) return;
    fetchData(chartTf);
    return () => { fetchRevision.current++; };
  }, [symbol, isGuidedTourStep]);

  useEffect(() => {
    if (!data || (location.state as { focus?: string } | null)?.focus !== 'fundamentals') return;
    window.requestAnimationFrame(() => {
      fundamentalsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, [data, location.state]);

  useEffect(() => {
    if (!data || !user || fundamentalsTrackedRef.current) return;
    fundamentalsTrackedRef.current = true;
    const views = incrementUserCounter(user.id, 'fundamentals_views');
    if (views >= 5) unlockAchievement('fundamentals_5').catch(() => {});
    if (views >= 25) unlockAchievement('fundamentals_25').catch(() => {});
  }, [data, user, unlockAchievement]);

  // Track VIEW_STOCK_DETAIL for gamification (once per symbol visit)
  const awardPageXPRef = useRef(awardPageXP);
  awardPageXPRef.current = awardPageXP;
  useEffect(() => {
    if (symbol && !viewTrackedRef.current) {
      viewTrackedRef.current = true;
      awardPageXPRef.current('VIEW_STOCK_DETAIL').catch(() => {});
    }
    return () => { viewTrackedRef.current = false; fundamentalsTrackedRef.current = false; };
  }, [symbol]);
  const handleTimeframeChange = useCallback((tf: string) => {
    if (tf === chartTf) return;
    setChartCandles([]);
    setPeriodReference(null);
    if (tf !== chartTf) trackFeatureUse('timeframe_changes').catch(() => {});
    setChartTf(tf);
    fetchData(tf);
  }, [fetchData, chartTf, trackFeatureUse]);

  const connectionProblem = !!fetchError && isTransient(fetchError);
  const errorText = connectionProblem ? 'No answer from the server. Check your connection and try again.' : fetchError;
  useAutoRetry(loading ? 'loading' : !data && connectionProblem ? 'failed' : 'done', () => { void fetchData(chartTf); });

  // A share the app knows stays on screen when the connection fails; the chart says so and tries again.
  if (!data && !loading && !(connectionProblem && known.sure)) {
    return (
      <div className="flex flex-col h-[100dvh] bg-background items-center justify-center px-6">
        <div className="w-14 h-14 rounded-full bg-loss/10 flex items-center justify-center mb-3">
          <Activity className="w-7 h-7 text-loss/70" />
        </div>
        <p className="text-sm font-semibold text-foreground">Stock data unavailable</p>
        <p className="text-[11px] text-muted-foreground/60 mt-1 text-center max-w-[260px]">
          {errorText || `We couldn't load details for ${symbol}. Please check the symbol or try again.`}
        </p>
        <div className="flex gap-2 mt-5">
          <button onClick={() => navigate(-1)} className="px-4 py-2 rounded-xl text-xs font-semibold text-muted-foreground hover:bg-muted/20 transition-colors">
            Go Back
          </button>
          <button onClick={() => fetchData(chartTf)} className="px-4 py-2 rounded-xl text-xs font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-colors active:scale-95">
            Retry
          </button>
        </div>
      </div>
    );
  }

  // Until the server has answered, the page shows what the device knows; an order waits for the real price.
  const shown: StockFundamentals = data ?? {
    name: known.name, symbol: known.symbol, yahooSymbol: known.yahooSymbol, exchange: known.exchange,
    price: known.price ?? 0, previousClose: 0, change: 0, changePercent: 0, currency: 'INR', candles: [],
  };
  const headerReference = !data
    ? (known.price && known.changePct !== null ? known.price / (1 + known.changePct / 100) : null)
    : periodReference ?? (chartLoading ? null : detailChangeReference(chartCandles, chartTf, shown.previousClose));
  const headerChange = headerReference ? shown.price - headerReference : null;
  const headerChangePct = headerReference && headerChange !== null ? headerChange / headerReference * 100 : null;
  const isUp = (headerChange ?? 0) >= 0;

  const fundItems: { icon: any; label: string; value: string; infoTerm?: string }[] = [];
  if (shown.marketCap != null) fundItems.push({ icon: Building2, label: 'Market Cap', value: formatLargeNumber(shown.marketCap), infoTerm: 'Market Cap' });
  if (shown.peRatio != null) fundItems.push({ icon: BarChart3, label: 'P/E Ratio', value: shown.peRatio.toFixed(2), infoTerm: 'P/E Ratio' });
  if (shown.eps != null) fundItems.push({ icon: DollarSign, label: 'EPS', value: formatMoneyINR(shown.eps), infoTerm: 'EPS' });
  if (shown.revenue != null) fundItems.push({ icon: Layers, label: 'Revenue', value: formatLargeNumber(shown.revenue), infoTerm: 'Revenue' });
  if (shown.dividendYield != null && shown.dividendYield > 0) fundItems.push({ icon: Target, label: 'Div Yield', value: `${(shown.dividendYield * 100).toFixed(2)}%`, infoTerm: 'Dividend Yield' });
  if (shown.volume != null) fundItems.push({ icon: Activity, label: 'Volume', value: shown.volume.toLocaleString('en-IN') });
  if (shown.avgVolume != null) fundItems.push({ icon: Layers, label: 'Avg Volume', value: shown.avgVolume.toLocaleString('en-IN') });
  if (shown.high52w != null) fundItems.push({ icon: TrendingUp, label: '52W High', value: formatMoneyINR(shown.high52w) });
  if (shown.low52w != null) fundItems.push({ icon: TrendingDown, label: '52W Low', value: formatMoneyINR(shown.low52w) });
  if (shown.beta != null) fundItems.push({ icon: Activity, label: 'Beta', value: shown.beta.toFixed(2) });

  const mainContent = (
    <div className={`flex flex-col ${isMobile ? 'h-[100dvh]' : 'h-full'} bg-background`}>
      <div data-ad-safe-zone-top="stock-detail-header" className="flex items-center gap-3 px-4 pt-4 pb-2 safe-area-top">
        <button aria-label="Back" onClick={() => navigate(-1)} className="p-2 -ml-2 rounded-xl hover:bg-muted/30 active:scale-95 transition-transform">
          <ArrowLeft className="w-5 h-5 text-foreground" />
        </button>
        <StockLogo symbol={shown.symbol} name={shown.name} size="md" />
        <div className="flex-1 min-w-0">
          <h1 className="text-base font-bold text-foreground truncate">{shown.name}</h1>
          <p className="text-[10px] text-muted-foreground/50 font-mono">{[displayStockSymbol(shown.yahooSymbol, shown.symbol), shown.exchange].filter(Boolean).join(' · ')}</p>
        </div>
        <button
          onClick={toggleWatchlist}
          disabled={watchlistBusy}
          className="relative w-10 h-10 rounded-xl flex items-center justify-center active:scale-90 transition-all disabled:opacity-50"
          style={{
            background: isInWatchlist
              ? 'linear-gradient(135deg, hsl(var(--primary) / 0.2) 0%, hsl(var(--primary) / 0.08) 100%)'
              : 'hsl(0 0% 100% / 0.04)',
            border: isInWatchlist
              ? '1px solid hsl(var(--primary) / 0.4)'
              : '1px solid hsl(0 0% 100% / 0.08)',
            backdropFilter: 'blur(12px)',
            boxShadow: isInWatchlist ? '0 0 16px -4px hsl(var(--primary) / 0.5)' : 'none',
          }}
          title={isInWatchlist ? 'Remove from watchlist' : 'Add to watchlist'}
        >
          {isInWatchlist ? (
            <BookmarkCheck className="w-4.5 h-4.5 text-primary" style={{ filter: 'drop-shadow(0 0 6px hsl(var(--primary) / 0.6))' }} />
          ) : (
            <Bookmark className="w-4.5 h-4.5 text-muted-foreground" />
          )}
        </button>
        <button
          onClick={() =>
            shareAsset({
              kind: 'stock',
              id: shown.yahooSymbol || shown.symbol,
              name: shown.name,
              priceText: formatMoneyINR(shown.price),
            })
          }
          className="w-10 h-10 rounded-xl flex items-center justify-center active:scale-90 transition-all"
          style={{
            background: 'hsl(0 0% 100% / 0.04)',
            border: '1px solid hsl(0 0% 100% / 0.08)',
            backdropFilter: 'blur(12px)',
          }}
          title="Share"
          aria-label="Share"
        >
          <Share2 className="w-4 h-4 text-muted-foreground" />
        </button>
      </div>

      <div data-tour-scroll="stock-detail" className="flex-1 overflow-y-auto pb-24 lg:pb-28">
        {/* Price Hero */}
        <div className="px-5 pt-3 pb-4">
          <div className="flex items-baseline gap-3">
            <AnimatedNumber
              value={shown.price}
              cacheKey={`stock:${shown.yahooSymbol || shown.symbol}`}
              format={v => formatMoneyINR(v)}
              className={`font-mono text-[32px] font-bold tracking-tight text-foreground transition-opacity duration-200 ${data ? '' : 'opacity-60'}`}
            />
          </div>
          <div className="flex items-center gap-2 mt-1" data-detail-change>
            <span className={`flex items-center gap-0.5 text-sm font-mono font-semibold ${headerChange === null ? 'text-muted-foreground' : isUp ? 'text-gain' : 'text-loss'}`}>
              {headerChange === null ? null : isUp ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
              <AnimatedNumber
                value={headerChange ?? 0}
                format={v => headerChange === null ? '—' : `${v >= 0 ? '+' : ''}${formatMoneyINR(v)}`}
                className=""
              />
            </span>
            <span className={`text-xs font-mono font-semibold px-2 py-0.5 rounded-full ${
              headerChangePct === null ? 'bg-muted/40 text-muted-foreground' : isUp ? 'bg-gain/10 text-gain' : 'bg-loss/10 text-loss'
            }`}>
              <AnimatedNumber
                value={headerChangePct ?? 0}
                format={v => headerChangePct === null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`}
                className=""
              />
            </span>
            <span className="text-xs text-muted-foreground">{chartTf}</span>
          </div>
        </div>

        {/* Banner between the price summary header and the chart/detail content. */}
        <div className="px-4"><BannerAdSlot placement="stock_detail_top" /></div>

        {/* Candlestick Chart with Indicators */}
        <StockChart
          livePrice={shown.price}
          loading={chartLoading || (loading && !data)}
          error={errorText}
          onRetry={() => { void fetchData(chartTf); }}
          candles={chartCandles}
          timeframe={chartTf}
          onTimeframeChange={handleTimeframeChange}
          onOpenFullChart={openFullChart}
          yahooSymbol={shown.yahooSymbol}
          marketRegion={isIndianSymbol(shown.yahooSymbol) ? 'IN' : 'US'}
        />

        {/* Sticky the upstream-style tab bar */}
        <StockDetailTabBar
          tabs={[
            { id: 'ai', label: 'AI Insights' },
            { id: 'technicals', label: 'Technicals' },
            { id: 'overview', label: 'Overview' },
          ] as StockDetailTab[]}
          activeId={activeTab}
          onChange={setActiveTab}
        />

        {!data ? <div aria-hidden className="mx-4 mt-3 h-40 rounded-2xl bg-card/40 animate-pulse" /> : <div className="pt-3 animate-fade-in" key={activeTab}>
        {activeTab === 'overview' && (<>
        {/* Price Range — Today + 52-Week bars, collapsible so the overview opens
            on a shorter, calmer surface. Expand to see where the current price
            sits inside each range. */}
        {((shown.dayHigh != null && shown.dayLow != null && shown.dayHigh > shown.dayLow) || (shown.high52w != null && shown.low52w != null)) && (
          <div className="px-4 pb-3">
            <Accordion type="single" collapsible>
              <SectionAccordionItem value="price-range" icon={Activity} label="Price Range">
                {shown.dayHigh != null && shown.dayLow != null && shown.dayHigh > shown.dayLow && (
                  <div className="rounded-xl bg-background/40 p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <p className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">Today's Range</p>
                      <span className="text-[10px] font-mono text-muted-foreground/60">
                        {(((shown.dayHigh - shown.dayLow) / shown.dayLow) * 100).toFixed(2)}%
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-[10px] font-mono">
                        <span className="text-loss">{formatMoneyINR(shown.dayLow)}</span>
                        <span className="text-gain">{formatMoneyINR(shown.dayHigh)}</span>
                      </div>
                      <div className="relative h-2 rounded-full bg-muted/30 overflow-hidden">
                        <div
                          className="absolute top-0 left-0 h-full rounded-full bg-gradient-to-r from-loss/60 via-warning/60 to-gain/60"
                          style={{ width: `${Math.min(100, Math.max(0, ((shown.price - shown.dayLow) / (shown.dayHigh - shown.dayLow)) * 100))}%` }}
                        />
                        <div
                          className="absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-foreground border-2 border-background shadow-md"
                          style={{ left: `${Math.min(97, Math.max(3, ((shown.price - shown.dayLow) / (shown.dayHigh - shown.dayLow)) * 100))}%` }}
                        />
                      </div>
                    </div>
                  </div>
                )}
                {shown.high52w != null && shown.low52w != null && (
                  <div className="rounded-xl bg-background/40 p-3 space-y-2.5">
                    <p className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">52-Week Range</p>
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-[10px] font-mono text-muted-foreground/60">
                        <span>{formatMoneyINR(shown.low52w)}</span>
                        <span>{formatMoneyINR(shown.high52w)}</span>
                      </div>
                      <div className="relative h-2 rounded-full bg-muted/30 overflow-hidden">
                        <div
                          className="absolute top-0 left-0 h-full rounded-full bg-gradient-to-r from-loss/60 via-warning/60 to-gain/60"
                          style={{ width: `${Math.min(100, Math.max(0, ((shown.price - shown.low52w) / (shown.high52w - shown.low52w)) * 100))}%` }}
                        />
                        <div
                          className="absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-foreground border-2 border-background shadow-md"
                          style={{ left: `${Math.min(97, Math.max(3, ((shown.price - shown.low52w) / (shown.high52w - shown.low52w)) * 100))}%` }}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </SectionAccordionItem>
            </Accordion>
          </div>
        )}

        {/* Market Depth + OHLC tile + per-stock note (ZeroStake sheet parity).
            Shared with the Watchlist row expansion so the UX stays consistent. */}
        <div className="px-4 pb-4">
          <WatchlistExpandedCard symbol={shown.yahooSymbol || shown.symbol} isIndex={(shown.yahooSymbol || '').startsWith('^')} />
        </div>

        {/* Sector / Industry */}
        {(shown.sector || shown.industry) && (
          <div className="px-4 pb-4">
            <div className="rounded-2xl bg-card/40 p-4 space-y-2">
              {shown.sector && (
                <div className="flex justify-between">
                  <span className="text-[10px] text-muted-foreground/50 uppercase tracking-wider">Sector</span>
                  <span className="text-xs font-semibold text-foreground/80">{shown.sector}</span>
                </div>
              )}
              {shown.industry && (
                <div className="flex justify-between">
                  <span className="text-[10px] text-muted-foreground/50 uppercase tracking-wider">Industry</span>
                  <span className="text-xs font-semibold text-foreground/80">{shown.industry}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Native ad ~30% into Overview content (after sector/industry, before fundamentals) */}
        <div className="px-4 pb-4"><NativeAdSlot placement="stock_overview" /></div>

        {/* ZeroStake-style collapsible info sections. Each expands to the same
            content the flat layout used to show; nothing is lost, just folded
            for scan-ability. */}
        <div ref={fundamentalsRef} className="px-4 pb-5 scroll-mt-20 space-y-2.5">
          <Accordion type="multiple" className="space-y-2.5">
            {/* Company Overview — About + CEO/Founded/HQ/Parent/ISIN/Website */}
            {(shown.about || shown.ceo || shown.managingDirector || shown.foundedYear || shown.headquarters || shown.website || shown.isin || shown.parentCompany) && (
              <SectionAccordionItem value="overview" icon={Building2} label="Company Overview">
                {shown.about && (
                  <div className="rounded-xl bg-background/40 p-3">
                    <AboutParagraph text={shown.about} />
                  </div>
                )}
                {(shown.ceo || shown.managingDirector || shown.foundedYear || shown.headquarters || shown.website || shown.isin || shown.parentCompany) && (
                  <div className="rounded-xl bg-background/40 p-3 space-y-2.5">
                    {shown.ceo && <InfoRow label="CEO" value={shown.ceo} />}
                    {shown.managingDirector && shown.managingDirector !== shown.ceo && <InfoRow label="Managing Director" value={shown.managingDirector} />}
                    {shown.foundedYear && <InfoRow label="Founded" value={String(shown.foundedYear)} />}
                    {shown.headquarters && <InfoRow label="Headquarters" value={shown.headquarters} />}
                    {shown.parentCompany && <InfoRow label="Parent" value={shown.parentCompany} />}
                    {shown.isin && <InfoRow label="ISIN" value={shown.isin} mono />}
                    {shown.website && (
                      <div className="flex justify-between items-center gap-3">
                        <span className="text-[10px] text-muted-foreground/50 uppercase tracking-wider">Website</span>
                        <a
                          href={shown.website.startsWith('http') ? shown.website : `https://${shown.website}`}
                          target="_blank" rel="noopener noreferrer"
                          className="text-xs font-semibold text-primary truncate max-w-[60%]"
                        >
                          {shown.website.replace(/^https?:\/\//, '')}
                        </a>
                      </div>
                    )}
                  </div>
                )}
              </SectionAccordionItem>
            )}

            {/* Fundamentals grid */}
            {fundItems.length > 0 && (
              <SectionAccordionItem value="fundamentals" icon={BarChart3} label="Fundamentals">
                <div className="grid grid-cols-2 gap-2.5">
                  {fundItems.map((item) => (
                    <FundCard key={item.label} icon={item.icon} label={item.label} value={item.value} infoTerm={item.infoTerm} />
                  ))}
                </div>
              </SectionAccordionItem>
            )}

            {/* Price Data — day OHLC + 52W range */}
            {(shown.dayOpen != null || shown.dayHigh != null || shown.dayLow != null || shown.dayPrevClose != null || shown.high52w != null) && (
              <SectionAccordionItem value="price-data" icon={LineChart} label="Price Data">
                <div className="rounded-xl bg-background/40 p-3 space-y-2.5">
                  {shown.dayOpen != null && <InfoRow label="Open" value={formatMoneyINR(shown.dayOpen)} />}
                  {shown.dayHigh != null && <InfoRow label="Day High" value={formatMoneyINR(shown.dayHigh)} />}
                  {shown.dayLow != null && <InfoRow label="Day Low" value={formatMoneyINR(shown.dayLow)} />}
                  {shown.dayPrevClose != null && <InfoRow label="Prev Close" value={formatMoneyINR(shown.dayPrevClose)} />}
                  {shown.high52w != null && <InfoRow label="52W High" value={formatMoneyINR(shown.high52w)} />}
                  {shown.low52w != null && <InfoRow label="52W Low" value={formatMoneyINR(shown.low52w)} />}
                  {shown.volume != null && <InfoRow label="Volume" value={shown.volume.toLocaleString('en-IN')} />}
                </div>
              </SectionAccordionItem>
            )}

            {/* Financials */}
            {(shown.peRatio != null || shown.eps != null || shown.marketCap != null || shown.revenue != null || shown.dividendYield != null) && (
              <SectionAccordionItem value="financials" icon={Landmark} label="Financials">
                <div className="rounded-xl bg-background/40 p-3 space-y-2.5">
                  {shown.marketCap != null && <InfoRow label="Market Cap" value={formatMoneyINR(shown.marketCap)} />}
                  {shown.peRatio != null && <InfoRow label="P/E Ratio" value={shown.peRatio.toFixed(2)} />}
                  {shown.eps != null && <InfoRow label="EPS (TTM)" value={formatMoneyINR(shown.eps)} />}
                  {shown.revenue != null && <InfoRow label="Revenue" value={formatMoneyINR(shown.revenue)} />}
                  {shown.dividendYield != null && <InfoRow label="Dividend Yield" value={`${(shown.dividendYield * 100).toFixed(2)}%`} />}
                </div>
              </SectionAccordionItem>
            )}

            {/* Shareholding Pattern */}
            {shown.shareholding && shown.shareholding.length > 0 && (
              <SectionAccordionItem value="shareholding" icon={PieChartIcon} label="Shareholding Pattern">
                <div className="rounded-xl bg-background/40 p-3 space-y-4">
                  <ShareholdingLegend />
                  {shown.shareholding.slice(0, 5).map((row) => (
                    <ShareholdingBar key={row.quarter} row={row} />
                  ))}
                </div>
              </SectionAccordionItem>
            )}
          </Accordion>
        </div>

        {niftyConstituents.length > 0 && (
          <div className="px-4 pb-5">
            <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider mb-3 px-1">NIFTY 50 Companies</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {niftyConstituents.map((stock) => (
                <button
                  key={stock.symbol}
                  onClick={() => openStockFlow({ symbol: stock.symbol, name: stock.name })}
                  className="min-h-14 rounded-2xl bg-card/40 p-3 text-left flex items-center gap-3 active:scale-[0.98] transition-transform"
                >
                  <StockLogo symbol={stock.symbol} name={stock.name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-foreground truncate">{stock.symbol}</p>
                    <p className="text-[11px] text-muted-foreground/60 truncate">{stock.name}</p>
                  </div>
                  <ChevronDown className="w-4 h-4 text-muted-foreground/40 -rotate-90" />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* SIP Holdings for this stock */}
        {(currentHolding || activeSipCount > 0) && (
          <div className="px-4 pb-5">
            <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider mb-3 px-1">Active Holdings</p>
            <div className="rounded-2xl bg-card/40 p-4 space-y-3">
              {currentHolding && (
                <>
                  <div className="flex justify-between items-center">
                    <span className="text-[10px] text-muted-foreground/50 uppercase tracking-wider">Total Invested</span>
                    <span className="text-sm font-mono font-bold text-foreground">{formatMoneyINR(currentHolding.total_invested)}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-[10px] text-muted-foreground/50 uppercase tracking-wider">Quantity</span>
                    <span className="text-sm font-mono font-bold text-foreground">{currentHolding.total_qty.toLocaleString('en-IN', { maximumFractionDigits: 4 })}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-[10px] text-muted-foreground/50 uppercase tracking-wider">Avg Price</span>
                    <span className="text-sm font-mono font-bold text-foreground">{formatMoneyINR(currentHolding.avg_price)}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-[10px] text-muted-foreground/50 uppercase tracking-wider">P&L</span>
                    <span className={`text-sm font-mono font-bold ${currentHolding.pnl >= 0 ? 'text-gain' : 'text-loss'}`}>
                      {currentHolding.pnl >= 0 ? '+' : ''}{formatMoneyINR(currentHolding.pnl)} ({currentHolding.pnlPct >= 0 ? '+' : ''}{currentHolding.pnlPct.toFixed(2)}%)
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/10">
                    <SipSellInlineButton
                      holdingId={currentHolding.id}
                      quantity={currentHolding.total_qty}
                      price={currentHolding.currentPrice}
                      hasUnits={currentHolding.total_qty > 0}
                      symbol={currentHolding.symbol}
                      assetType={currentHolding.asset_type as 'stock' | 'crypto'}
                      variant="cta"
                    />
                    <button
                      onClick={() => setSipOpen(true)}
                      className="min-h-11 rounded-xl bg-gain/25 backdrop-blur-md border border-gain/45 shadow-[inset_0_1px_0_hsl(0_0%_100%/0.10)] text-xs font-bold text-gain active:scale-[0.97] transition-transform"
                    >
                      Buy more
                    </button>
                  </div>
                </>
              )}
              {activeSipCount > 0 && (
                <div className="flex justify-between items-center pt-1 border-t border-border/10">
                  <span className="text-[10px] text-muted-foreground/50 uppercase tracking-wider">Active SIPs</span>
                  <span className="text-xs font-semibold text-primary">{activeSipCount} running</span>
                </div>
              )}
            </div>
          </div>
        )}
        </>)}

        {activeTab === 'technicals' && (
          <div className="px-4 pb-5 space-y-4">
            <StockDetailTechnicals
              yahooSymbol={shown.yahooSymbol}
              timeframe={TF_MAP[chartTf] || 'SD_1D'}
              marketRegion={isIndianSymbol(shown.yahooSymbol) ? 'IN' : 'US'}
              lastCandle={chartCandles[chartCandles.length - 1]}
              adSlot={<NativeAdSlot placement="stock_technicals" />}
            />
          </div>
        )}


        {activeTab === 'ai' && (
          <div className="px-4 pb-5 space-y-4">
            <AISignals symbol={shown.symbol} yahooSymbol={shown.yahooSymbol} timeframe={TF_MAP[chartTf] || 'SD_1D'} guidedTour={isGuidedTourStep} />
            <NativeAdSlot placement="ai_insight_stock" />
          </div>
        )}

        <DiscoverMoreStocks currentSymbol={shown.yahooSymbol} currentSector={shown.sector} />
        </div>}
      </div>

      {/* Sticky Bottom Actions — hidden for untradeable assets (indices, metals) */}
      {!isUntradeable(shown.symbol, shown.yahooSymbol) && (
        <div data-ad-safe-zone className="fixed bottom-0 left-0 right-0 z-30 bg-background/80 backdrop-blur-xl border-t border-border/20 safe-area-bottom">
          <div className={`grid gap-2.5 p-3.5 max-w-md mx-auto lg:max-w-none lg:mx-0 lg:px-4 ${METAL_SYMBOLS.has((shown.yahooSymbol || '').toUpperCase()) ? 'grid-cols-2 lg:grid-cols-2' : 'grid-cols-[0.72fr_1fr_1fr] lg:grid-cols-3'}`}>
            {!METAL_SYMBOLS.has((shown.yahooSymbol || '').toUpperCase()) && (
              <button
                onClick={() => setSipOpen(true)}
                className="h-[52px] lg:h-14 px-4 rounded-2xl text-sm lg:text-base font-bold flex items-center justify-center gap-1.5 bg-gradient-to-r from-primary to-blue-500 text-white shadow-lg shadow-primary/20 active:scale-[0.97] transition-transform"
              >
                <Repeat className="w-4 h-4" />
                SIP
              </button>
            )}
            <button
              onClick={() => setTradeSheet({ open: true, side: 'sell' })}
              className="h-[52px] lg:h-14 rounded-2xl text-sm lg:text-base font-bold flex items-center justify-center gap-2 bg-gradient-to-r from-loss to-rose-500 text-white shadow-lg shadow-loss/20 active:scale-[0.97] transition-transform"
            >
              <TrendingDown className="w-4 h-4" />
              Sell
            </button>
            <button
              onClick={() => setTradeSheet({ open: true, side: 'buy' })}
              className="h-[52px] lg:h-14 rounded-2xl text-sm lg:text-base font-bold flex items-center justify-center gap-2 bg-gradient-to-r from-gain to-emerald-500 text-white shadow-lg shadow-gain/20 active:scale-[0.97] transition-transform"
            >
              <TrendingUp className="w-4 h-4" />
              Buy
            </button>
          </div>
        </div>
      )}

      <TradeBottomSheet
        open={tradeSheet.open}
        onClose={() => setTradeSheet({ ...tradeSheet, open: false })}
        side={tradeSheet.side}
        symbol={shown.symbol}
        yahooSymbol={shown.yahooSymbol}
        price={data?.price ?? 0}
        stockName={shown.name}
      />

      <SipCreateModal
        open={sipOpen}
        onClose={() => setSipOpen(false)}
        defaultAssetType="stock"
        defaultSymbol={shown.symbol}
        name={shown.name}
        priceInr={data?.price}
        defaultMarketRegion={isIndianSymbol(shown.yahooSymbol) ? 'IN' : 'US'}
      />
    </div>
  );

  if (!isMobile) {
    return <DesktopLayout hideSidebar hideBackButton>{mainContent}</DesktopLayout>;
  }

  return mainContent;
}
function FundCard({ icon: Icon, label, value, infoTerm }: { icon: any; label: string; value: string; infoTerm?: string }) {
  const unavailable = value === 'Data temporarily unavailable';
  return (
    <div className="rounded-2xl bg-card/40 p-3.5 space-y-1.5">
      <div className="flex items-center gap-1.5">
        <Icon className="w-3 h-3 text-muted-foreground/40" />
        <p className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">{label}</p>
        {infoTerm && <InfoButton term={infoTerm} size={11} showLearningHint={false} />}
      </div>
      <p className={`${unavailable ? 'font-sans text-[10px] leading-snug text-muted-foreground/50' : 'font-mono text-sm font-bold text-foreground'}`}>{value}</p>
    </div>
  );
}

function InfoRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex justify-between items-start gap-3">
      <span className="text-[10px] text-muted-foreground/50 uppercase tracking-wider shrink-0 pt-0.5">{label}</span>
      <span className={`text-xs font-semibold text-foreground/80 text-right ${mono ? 'font-mono' : ''}`}>{value}</span>
    </div>
  );
}

function SectionAccordionItem({
  value,
  icon: Icon,
  label,
  children,
}: {
  value: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <AccordionItem value={value} className="border-0 rounded-2xl bg-card/40 overflow-hidden">
      <AccordionTrigger className="px-4 py-3.5 hover:no-underline hover:bg-card/60 transition-colors [&[data-state=open]]:border-b [&[data-state=open]]:border-border/30">
        <div className="flex items-center gap-2.5">
          <Icon className="w-4 h-4 text-foreground/70" />
          <span className="text-sm font-semibold text-foreground">{label}</span>
        </div>
      </AccordionTrigger>
      <AccordionContent className="px-3 pt-3 pb-3 space-y-3">
        {children}
      </AccordionContent>
    </AccordionItem>
  );
}

function AboutParagraph({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const limit = 240;
  const needsClamp = text.length > limit;
  const shown = expanded || !needsClamp ? text : text.slice(0, limit).trimEnd() + '…';
  return (
    <div className="space-y-2">
      <p className="text-[11.5px] leading-relaxed text-foreground/75 whitespace-pre-line">{shown}</p>
      {needsClamp && (
        <button
          onClick={() => setExpanded(e => !e)}
          className="text-[10px] font-semibold uppercase tracking-wider text-primary active:scale-95 transition-transform"
        >
          {expanded ? 'Show less' : 'Read more'}
        </button>
      )}
    </div>
  );
}

const SHAREHOLDING_COLORS: Record<keyof ShareholdingQuarter, string> = {
  quarter: '',
  promoters: 'bg-blue-500',
  fii: 'bg-emerald-500',
  dii: 'bg-amber-500',
  publicHolders: 'bg-purple-500',
  others: 'bg-rose-400',
};
const SHAREHOLDING_LABELS: Array<{ key: Exclude<keyof ShareholdingQuarter, 'quarter'>; label: string }> = [
  { key: 'promoters', label: 'Promoters' },
  { key: 'fii', label: 'FII' },
  { key: 'dii', label: 'DII' },
  { key: 'publicHolders', label: 'Public' },
  { key: 'others', label: 'Others' },
];

function ShareholdingLegend() {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1.5">
      {SHAREHOLDING_LABELS.map(({ key, label }) => (
        <div key={key} className="flex items-center gap-1.5">
          <span className={`w-2.5 h-2.5 rounded-sm ${SHAREHOLDING_COLORS[key]}`} />
          <span className="text-[10px] text-muted-foreground/70">{label}</span>
        </div>
      ))}
    </div>
  );
}

function ShareholdingBar({ row }: { row: ShareholdingQuarter }) {
  const total = Math.max(
    0.01,
    row.promoters + row.fii + row.dii + row.publicHolders + row.others,
  );
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[10px] text-muted-foreground/60 font-mono">{row.quarter}</span>
        <span className="text-[10px] text-muted-foreground/40 font-mono">100%</span>
      </div>
      <div className="flex h-5 rounded-md overflow-hidden bg-muted/20">
        {SHAREHOLDING_LABELS.map(({ key, label }) => {
          const pct = (row[key] / total) * 100;
          if (pct < 0.5) return null;
          return (
            <div
              key={key}
              className={`${SHAREHOLDING_COLORS[key]} transition-all`}
              style={{ width: `${pct}%` }}
              title={`${label}: ${row[key].toFixed(2)}%`}
            />
          );
        })}
      </div>
      <div className="grid grid-cols-5 gap-1 text-[10px] font-mono text-muted-foreground/70">
        {SHAREHOLDING_LABELS.map(({ key, label }) => (
          <div key={key} className="flex flex-col items-center">
            <span>{label}</span>
            <span className="text-foreground/80 font-semibold">{row[key].toFixed(1)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { ArrowLeft, TrendingUp, TrendingDown, BarChart3, DollarSign, Activity, Building2, Target, ArrowUpRight, ArrowDownRight, CandlestickChart, Layers, ChevronDown, Repeat, Bookmark, BookmarkCheck, Maximize2, Share2 } from 'lucide-react';
import { shareAsset } from '@/lib/shareAsset';
import { useIsMobile } from '@/hooks/use-mobile';
import DesktopLayout from '@/components/DesktopLayout';
import { toast } from 'sonner';
import { createChart, ColorType, IChartApi, CandlestickSeries, HistogramSeries, LineSeries, AreaSeries, ISeriesApi } from 'lightweight-charts';
import { formatIstTick, formatIstFull } from '@/lib/chartTime';
import { isStockMarketOpen } from '@/lib/tradePriceSafety';
import { useTradingStore } from '@/stores/tradingStore';
import { fetchYahooFinanceData, YahooCandle } from '@/lib/yahooFinance';
import { useLiveStockPrice } from '@/hooks/useLivePrice';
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
import NativeAdSlot from '@/components/ads/NativeAdSlot';
import BannerAdSlot from '@/components/ads/BannerAdSlot';
import { DiscoverMoreStocks } from '@/components/DiscoverMore';
import AssetResearchNotes from '@/components/AssetResearchNotes';
import { setActiveAiContext, clearActiveAiContext } from '@/lib/localAiNotifications';
import InfoButton from '@/components/InfoButton';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { useAuth } from '@/contexts/AuthContext';
import { incrementUserCounter } from '@/lib/userLocalStorage';
import { addRecentlyViewedStock, updateRecentlyViewedStock } from '@/lib/recentlyViewedStocks';
import { useOpenStock } from '@/hooks/useOpenStock';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { US_STOCK_UNIVERSE } from '@/data/usStockUniverse';
import { useFeatureEnabled } from '@/lib/featureFlags';
import { syncNativeAppOpenSuppression, trackStockDetailOpenForAd } from '@/lib/adService';
import { isFreshDetailSnapshot } from '@/lib/detailCachePolicy';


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

// Timeframes that represent a *period* (change measured from the start of the
// period). Everything else (1D + intraday intervals) shows today's change vs
// the previous close, which is what market data providers report.
const PERIOD_TIMEFRAMES = new Set(['1W', '1M', '3M', '6M', '1Y', '5Y']);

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
function StockChart({ candles, timeframe, onTimeframeChange, onOpenFullChart, yahooSymbol, marketRegion }: {
  candles: YahooCandle[];
  timeframe: string;
  onTimeframeChange: (tf: string) => void;
  onOpenFullChart: () => void;
  yahooSymbol: string;
  marketRegion: 'IN' | 'US';
}) {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartApiRef = useRef<IChartApi | null>(null);
  const [chartMode, setChartMode] = useState<'candle' | 'line'>('line');
  const [chartMenuOpen, setChartMenuOpen] = useState(false);
  const activeCcy = useActiveCurrency();
  // IMPORTANT: parent fetchData() normalises ALL candle prices to INR (US stocks
  // are multiplied by USD→INR rate). So chart data is canonical INR regardless
  // of stock origin. The formatter converts INR → active display currency.
  const priceSym = activeCcy === 'USD' ? '$' : '₹';
  const fxRate = getCachedUsdToInrRate() || 85.5;
  const convertForDisplay = (p: number) => (activeCcy === 'USD' ? p / fxRate : p);


  const indicatorSeriesRef = useRef<Map<string, any>>(new Map());
  // Live-update refs — used by the market-hours ticker to mutate the open bar.
  const liveSeriesRef = useRef<ISeriesApi<any> | null>(null);
  const liveBarsRef = useRef<any[]>([]);
  const liveModeRef = useRef<'candle' | 'line'>('line');

  useEffect(() => {
    if (!chartContainerRef.current || !candles.length) return;

    // Cleanup previous
    if (chartApiRef.current) {
      try { chartApiRef.current.remove(); } catch { /* chart already disposed */ }
      chartApiRef.current = null;
      indicatorSeriesRef.current.clear();
    }

    const isLight = !document.documentElement.classList.contains('dark');
    const textColor = isLight ? 'rgba(15,23,42,0.6)' : 'rgba(255,255,255,0.4)';
    const gridColor = isLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.03)';
    const chart = createChart(chartContainerRef.current, {
      width: chartContainerRef.current.clientWidth,
      height: 280,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor,
        fontSize: 10,
      },
      grid: {
        vertLines: { color: gridColor },
        horzLines: { color: gridColor },
      },
      crosshair: { mode: 0 },
      rightPriceScale: {
        borderVisible: false,
        scaleMargins: { top: 0.1, bottom: 0.2 },
      },
      timeScale: {
        borderVisible: false,
        // Only the intraday 1D view needs hh:mm tick labels. Higher
        // timeframes (1W/1M/1Y) get clean date-only labels like TradingView.
        timeVisible: ['5m', '15m', '1H', '4H', '1D'].includes(timeframe),
        secondsVisible: false,
        tickMarkFormatter: (time: any, tickMarkType: number) => formatIstTick(time, tickMarkType),
      },
      localization: {
        timeFormatter: (time: any) => formatIstFull(time),
        priceFormatter: (p: number) => priceSym + convertForDisplay(p).toLocaleString(activeCcy === 'USD' ? 'en-US' : 'en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      },

      handleScroll: { vertTouchDrag: false },
    });

    chartApiRef.current = chart;

    if (chartMode === 'candle') {
      const candleSeries = chart.addSeries(CandlestickSeries, {
        upColor: 'hsl(142, 71%, 45%)',
        downColor: 'hsl(0, 84%, 60%)',
        borderUpColor: 'hsl(142, 71%, 45%)',
        borderDownColor: 'hsl(0, 84%, 60%)',
        wickUpColor: 'hsl(142, 71%, 45%)',
        wickDownColor: 'hsl(0, 84%, 60%)',
      });
      const bars = candles.map(c => ({
        time: c.time as any,
        open: c.open, high: c.high, low: c.low, close: c.close,
      }));
      candleSeries.setData(bars);
      liveSeriesRef.current = candleSeries;
      liveBarsRef.current = bars;
      liveModeRef.current = 'candle';
    } else {
      const areaSeries = chart.addSeries(AreaSeries, {
        lineColor: 'hsl(217, 91%, 60%)',
        topColor: 'rgba(59, 130, 246, 0.28)',
        bottomColor: 'rgba(59, 130, 246, 0.02)',
        lineWidth: 2,
      });
      const bars = candles.map(c => ({ time: c.time as any, value: c.close }));
      areaSeries.setData(bars);
      liveSeriesRef.current = areaSeries;
      liveBarsRef.current = bars;
      liveModeRef.current = 'line';
    }

    // Volume — only show in candle mode
    if (chartMode === 'candle') {
      const volSeries = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceScaleId: 'vol',
      });
      chart.priceScale('vol').applyOptions({
        scaleMargins: { top: 0.85, bottom: 0 },
      });
      volSeries.setData(candles.map(c => ({
        time: c.time as any,
        value: c.volume,
        color: c.close >= c.open ? 'rgba(34,197,94,0.15)' : 'rgba(239,68,68,0.15)',
      })));
    }

    chart.timeScale().fitContent();
    // 1D timeframe is intraday (5m bars) — zoom to the last available trading
    // session in the data. This works for both IN (NSE) and US (NYSE/Nasdaq),
    // including when the US market hasn't opened yet in IST: we anchor to the
    // last bar and look back one session length (6.25h IN / 6.5h US).
    if (timeframe === '1D' && candles.length) {
      const firstBar = candles[0]?.time as number | undefined;
      const lastBar = candles[candles.length - 1]?.time as number | undefined;
      if (typeof firstBar === 'number' && typeof lastBar === 'number') {
        const sessionSec = (marketRegion === 'IN' ? 6.25 : 6.5) * 3600;
        const from = Math.max(lastBar - sessionSec, firstBar);
        const to = lastBar + 5 * 60; // small right padding
        if (to > from) {
          try { chart.timeScale().setVisibleRange({ from: from as any, to: to as any }); } catch {}
        }
      }
    }

    let disposed = false;
    const handleResize = () => {
      if (!disposed && chartContainerRef.current) {
        chart.applyOptions({ width: chartContainerRef.current.clientWidth });
      }
    };
    window.addEventListener('resize', handleResize);

    return () => {
      disposed = true;
      window.removeEventListener('resize', handleResize);
      chartApiRef.current = null;
      liveSeriesRef.current = null;
      liveBarsRef.current = [];
      indicatorSeriesRef.current.clear();
      try { chart.remove(); } catch { /* chart already disposed */ }
    };
  }, [candles, chartMode, timeframe, marketRegion, activeCcy]);

  // Live tick during market hours — only meaningful on the intraday 1D view
  // (which uses 5-minute bars). Mutate the open bar in place; do NOT call
  // setData so the user's pan/zoom isn't reset.
  //
  // Polling policy:
  //   - Poll every 5s for the currently visible stock only.
  //   - India (NSE/BSE): only during regular session hours.
  //   - US: always allow — Yahoo's regularMarketPrice covers pre/post-market too.
  //   - Pause when the page is hidden (tab backgrounded / app in background),
  //     resume automatically on visibilitychange.
  //   - Skip a tick if the previous request is still in flight (dedup).
  // Live tick: subscribe to the centralized live-market store (fed by the
  // single Yahoo poll in liveMarketBootstrap). This replaces the old per-page
  // 5s polling loop — see @/lib/liveMarketBootstrap.
  const liveMeta = useMemo(
    () => ({
      yahooSymbol,
      region: marketRegion,
      symbolIsYahoo: !!yahooSymbol && (yahooSymbol.includes('.') || yahooSymbol.startsWith('^')),
      // Detail-page owner: 5s ticks while page is open, auto-pauses on unmount.
      refreshMs: 5_000,
    }),
    [yahooSymbol, marketRegion],
  );
  const liveQuote = useLiveStockPrice(yahooSymbol, liveMeta);

  useEffect(() => {
    if (timeframe !== '1D') return;
    if (!liveQuote || !liveQuote.price) return;
    const isUS = marketRegion === 'US';
    const liveFx = getCachedUsdToInrRate() || fxRate;
    const price = isUS ? liveQuote.price * liveFx : liveQuote.price;
    const series = liveSeriesRef.current;
    const bars = liveBarsRef.current;
    if (!series || !bars.length) return;
    const tfSec = 300;
    const nowSec = Math.floor(Date.now() / 1000);
    const bucketStart = Math.floor(nowSec / tfSec) * tfSec;
    const last = bars[bars.length - 1];
    const lastTime = typeof last?.time === 'number' ? last.time : null;
    if (lastTime == null) return;
    try {
      if (liveModeRef.current === 'line') {
        if (bucketStart > lastTime) {
          const bar = { time: bucketStart, value: price };
          series.update(bar);
          bars.push(bar);
        } else {
          const bar = { time: lastTime, value: price };
          series.update(bar);
          bars[bars.length - 1] = bar;
        }
      } else {
        if (bucketStart > lastTime) {
          const bar = { time: bucketStart, open: price, high: price, low: price, close: price };
          series.update(bar);
          bars.push(bar);
        } else {
          const bar = {
            ...last,
            high: Math.max(last.high, price),
            low: Math.min(last.low, price),
            close: price,
          };
          series.update(bar);
          bars[bars.length - 1] = bar;
        }
      }
    } catch { /* chart was disposed mid-tick */ }
  }, [liveQuote, timeframe, marketRegion, fxRate]);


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
      <div
        ref={chartContainerRef}
        className="w-full touch-pan-x [&_a]:!hidden"
        style={{ height: 280, overscrollBehavior: 'contain' }}
      />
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
  const { symbol } = useParams<{ symbol: string }>();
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
  const { marketRegion, setSelectedSymbol, setMarketRegion, watchlist, loadUserWatchlist, positions } = useTradingStore(useShallow((s) => ({ marketRegion: s.marketRegion, setSelectedSymbol: s.setSelectedSymbol, setMarketRegion: s.setMarketRegion, watchlist: s.watchlist, loadUserWatchlist: s.loadUserWatchlist, positions: s.positions })));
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
  const pageLiveMeta = useMemo(
    () => data?.yahooSymbol
      ? {
          yahooSymbol: data.yahooSymbol,
          region: (isIndianSymbol(data.yahooSymbol) ? 'IN' : 'US') as 'IN' | 'US',
          symbolIsYahoo: data.yahooSymbol.includes('.') || data.yahooSymbol.startsWith('^'),
          refreshMs: 5_000,
        }
      : undefined,
    [data?.yahooSymbol],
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


  const toggleWatchlist = useCallback(async () => {
    if (!symbol || watchlistBusy) return;
    setWatchlistBusy(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        toast.error('Please sign in to use the watchlist');
        return;
      }
      if (isInWatchlist) {
        await supabase.from('user_watchlist').delete().eq('user_id', user.id).eq('symbol', symbol);
        toast.success(`${symbol} removed from watchlist`);
      } else {
        await supabase.from('user_watchlist').insert({
          user_id: user.id,
          symbol,
          sort_order: watchlist.length,
        });
        const nextWatchlistCount = watchlist.length + 1;
        awardPageXP('WATCHLIST_ADD').catch(() => {});
        if (nextWatchlistCount >= 5) unlockAchievement('watchlist_5').catch(() => {});
        if (nextWatchlistCount >= 15) unlockAchievement('watchlist_15').catch(() => {});
        toast.success(`${symbol} added to watchlist`);
      }
      await loadUserWatchlist();
    } catch (e) {
      toast.error('Failed to update watchlist');
    } finally {
      setWatchlistBusy(false);
    }
  }, [symbol, isInWatchlist, watchlist.length, loadUserWatchlist, watchlistBusy, awardPageXP, unlockAchievement]);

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
      periodRefRef.current = PERIOD_TIMEFRAMES.has(tf) ? cached.data.previousClose : null;
      setLoading(false);
      hasLoadedRef.current = true;
      return;
    }
    if (!hasLoadedRef.current) setLoading(true);
    setFetchError(null);

    try {
      const decodedRouteSymbol = decodeURIComponent(symbol).trim();
      const normalizedSymbol = decodedRouteSymbol
        .replace(/^M_MFIN(?=\.|$)/i, 'M&MFIN')
        .replace(/^M_M(?=\.|$)/i, 'M&M');
      const isNifty50Page = NIFTY_50_INDEX_SYMBOLS.has(normalizedSymbol.toUpperCase());
      const legacyYahooAliases: Record<string, string> = {
        ZOMATO: 'ETERNAL.NS',
        'ZOMATO.NS': 'ETERNAL.NS',
        TATAMOTORS: 'TMPV.NS',
        'TATAMOTORS.NS': 'TMPV.NS',
        'TATAMOTORS.BO': 'TMPV.BO',
      };
      const candidateSymbols = Array.from(new Set([
        normalizedSymbol,
        decodedRouteSymbol,
        normalizedSymbol.replace(/-/g, '.'),
        normalizedSymbol.replace(/\./g, '-'),
        normalizedSymbol.replace(/&/g, '_'),
      ].filter(Boolean)));

      const [stockRowRes, rate, niftyRowsRes] = await Promise.all([
        supabase
          .from('watchlist_stocks')
          .select('symbol, name, yahoo_symbol, stock_type, pe_ratio, market_cap, eps, revenue, dividend_yield, fundamentals_status, fundamentals_checked_at, fundamentals_source_symbol')
          .in('symbol', candidateSymbols)
          .maybeSingle(),
        getUsdToInrRate(),
        isNifty50Page
          ? supabase
              .from('watchlist_stocks')
              .select('symbol, name, yahoo_symbol')
              .in('symbol', [...NIFTY_50_SYMBOLS])
              .eq('is_active', true)
          : Promise.resolve({ data: null }),
      ]);

      if (isNifty50Page) {
        const rows = (niftyRowsRes.data || []) as NiftyConstituent[];
        const orderedRows = [...rows].sort((a, b) => NIFTY_50_SYMBOLS.indexOf(a.symbol as any) - NIFTY_50_SYMBOLS.indexOf(b.symbol as any));
        setNiftyConstituents(orderedRows);
      } else {
        setNiftyConstituents([]);
      }

      const stockRow = stockRowRes.data as any;
      const isMetal = METAL_SYMBOLS.has(normalizedSymbol.toUpperCase());
      let rawYahooSym = isMetal
        ? normalizedSymbol.toUpperCase()
        : stockRow?.yahoo_symbol || (normalizedSymbol.includes('.') || normalizedSymbol.startsWith('^') ? normalizedSymbol : (marketRegion === 'US' ? normalizedSymbol : `${normalizedSymbol}.NS`));
      let yahooSym = legacyYahooAliases[rawYahooSym.toUpperCase()] || rawYahooSym;
      const displaySymbol = stockRow?.symbol || normalizedSymbol;
      let name = displayStockSymbol(yahooSym, stockRow?.name || displaySymbol);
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
      const fetchPair = (sym: string, region: 'IN' | 'US') => Promise.all([
        fetchYahooFinanceData(sym, TF_MAP[tf] || 'SD_1D', false, region, false, true),
        tf === '1D'
          ? Promise.resolve(null)
          : fetchYahooFinanceData(sym, 'SD_1D', false, region, false, true).catch(() => null),
      ]);

      let chartData: Awaited<ReturnType<typeof fetchYahooFinanceData>>;
      let intradayData: Awaited<ReturnType<typeof fetchYahooFinanceData>> | null;
      try {
        [chartData, intradayData] = await fetchPair(yahooSym, resolvedRegion);
      } catch (primaryErr) {
        // Fallback: when stock isn't in our `watchlist_stocks` table the code
        // above blindly appends `.NS` for IN-region users — that 404s for US
        // tickers like MU, NVDA, etc. Retry as a plain US symbol before giving up.
        const canRetryAsUs = !isMetal && !stockRow?.yahoo_symbol &&
          !normalizedSymbol.includes('.') && !normalizedSymbol.startsWith('^') &&
          usMarketEnabled && resolvedRegion === 'IN';
        if (!canRetryAsUs) throw primaryErr;
        const usSym = normalizedSymbol.toUpperCase();
        [chartData, intradayData] = await fetchPair(usSym, 'US');
        yahooSym = usSym;
        rawYahooSym = usSym;
        resolvedRegion = 'US';
        const usEntry = US_STOCK_UNIVERSE.find((s) => s.symbol === usSym);
        name = displayStockSymbol(usSym, usEntry?.name || stockRow?.name || displaySymbol);
      }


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
      let refPrice = prevCloseFinal;
      if (PERIOD_TIMEFRAMES.has(tf) && candles.length > 1) {
        // Candles are already converted to INR for US stocks
        refPrice = candles[0].close || candles[0].open;
        periodRefRef.current = refPrice;
      } else {
        periodRefRef.current = null;
      }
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
        name, symbol: displaySymbol, yahooSymbol: yahooSym, price, previousClose: refPrice,
        change, changePercent: changePct, currency: 'INR',
        exchange: chartData.exchangeName || (isIndian ? 'NSE' : 'NASDAQ'),
        candles,
        marketCap: stockRow?.market_cap != null ? Number(stockRow.market_cap) * convRate : undefined,
        peRatio: stockRow?.pe_ratio != null ? Number(stockRow.pe_ratio) : undefined,
        eps: stockRow?.eps != null ? Number(stockRow.eps) * convRate : undefined,
        revenue: stockRow?.revenue != null ? Number(stockRow.revenue) * convRate : undefined,
        dividendYield: stockRow?.dividend_yield != null ? Number(stockRow.dividend_yield) : undefined,
        high52w: candleHigh,
        low52w: candleLow,
        volume: latestVolume,
        avgVolume: avgVol,
        dayHigh,
        dayLow,
      };
      setData(baseData);
      setLoading(false);
      hasLoadedRef.current = true;
      // Write through to module cache so the next visit paints instantly.
      detailCache.set(DETAIL_KEY(displaySymbol, tf), { data: baseData, candles, ts: Date.now() });
      detailCache.set(DETAIL_KEY(symbol, tf), { data: baseData, candles, ts: Date.now() });
      if (detailCache.size > 48) {
        const oldest = detailCache.keys().next().value;
        if (oldest !== undefined) detailCache.delete(oldest);
      }
      addRecentlyViewedStock({ symbol: displaySymbol, name, price, changePercent: changePct, volume: latestVolume });


      // 3) Enrich with fundamentals in the background (non-blocking).
      if (tf === '1D') supabase.functions
        .invoke('yahoo-finance-fundamentals', { body: { symbol: yahooSym } })
        .then(({ data: fundData }) => {
          if (!fundData || fundData.error) return;
          setData(prev => {
            if (!prev || prev.yahooSymbol !== yahooSym) return prev;
            const enriched = {
              ...prev,
            marketCap: fundData.marketCap != null ? fundData.marketCap * convRate : prev.marketCap,
            peRatio: fundData.peRatio ?? prev.peRatio,
            eps: fundData.eps != null ? fundData.eps * convRate : prev.eps,
            revenue: fundData.revenue != null ? fundData.revenue * convRate : prev.revenue,
            high52w: fundData.high52w ? fundData.high52w * convRate : prev.high52w,
            low52w: fundData.low52w ? fundData.low52w * convRate : prev.low52w,
            sector: fundData.sector || prev.sector,
            industry: fundData.industry || prev.industry,
            volume: fundData.volume ?? prev.volume,
            avgVolume: fundData.avgVolume ?? prev.avgVolume,
            dividendYield: fundData.dividendYield ?? prev.dividendYield,
            beta: fundData.beta ?? prev.beta,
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
      console.error('Failed to load stock data', e);
      setFetchError(e instanceof Error ? e.message : 'Stock data unavailable');
      setLoading(false);
    }
  }, [symbol, marketRegion, usMarketEnabled]);

  useEffect(() => {
    if (isGuidedTourStep) return;
    fetchData(chartTf);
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
    if (tf !== chartTf) trackFeatureUse('timeframe_changes').catch(() => {});
    setChartTf(tf);
    fetchData(tf);
  }, [fetchData, chartTf, trackFeatureUse]);

  if (loading) {
    return (
      <div className="flex flex-col h-[100dvh] bg-background">
        <div className="flex items-center gap-3 px-4 pt-4 pb-3 safe-area-top">
          <button onClick={() => navigate(-1)} className="p-2 -ml-2 rounded-xl hover:bg-muted/30">
            <ArrowLeft className="w-5 h-5 text-foreground" />
          </button>
          <div className="h-5 w-32 bg-muted/30 rounded animate-pulse" />
        </div>
        <div className="flex-1 px-4 space-y-4 overflow-y-auto pb-28">
          <div className="h-20 bg-card/40 rounded-2xl animate-pulse" />
          <div className="h-[280px] bg-card/40 rounded-2xl animate-pulse" />
          <div className="grid grid-cols-2 gap-2.5">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="h-16 bg-card/40 rounded-2xl animate-pulse" />
            ))}
          </div>
        </div>
        {/* Sticky Bottom Actions placeholder — visible while loading */}
        <div data-ad-safe-zone className="fixed bottom-0 left-0 right-0 z-30 bg-background/80 backdrop-blur-xl border-t border-border/20 safe-area-bottom">
          <div className="flex gap-2.5 p-3.5 max-w-md mx-auto">
            <div className="h-[52px] w-[88px] rounded-2xl bg-muted/20 animate-pulse" />
            <div className="flex-1 h-[52px] rounded-2xl bg-muted/20 animate-pulse" />
            <div className="flex-1 h-[52px] rounded-2xl bg-muted/20 animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex flex-col h-[100dvh] bg-background items-center justify-center px-6">
        <div className="w-14 h-14 rounded-full bg-loss/10 flex items-center justify-center mb-3">
          <Activity className="w-7 h-7 text-loss/70" />
        </div>
        <p className="text-sm font-semibold text-foreground">Stock data unavailable</p>
        <p className="text-[11px] text-muted-foreground/60 mt-1 text-center max-w-[260px]">
          {fetchError || `We couldn't load details for ${symbol}. Please check the symbol or try again.`}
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

  const isUp = data.change >= 0;

  const fundItems: { icon: any; label: string; value: string; infoTerm?: string }[] = [];
  if (data.marketCap != null) fundItems.push({ icon: Building2, label: 'Market Cap', value: formatLargeNumber(data.marketCap), infoTerm: 'Market Cap' });
  if (data.peRatio != null) fundItems.push({ icon: BarChart3, label: 'P/E Ratio', value: data.peRatio.toFixed(2), infoTerm: 'P/E Ratio' });
  if (data.eps != null) fundItems.push({ icon: DollarSign, label: 'EPS', value: formatMoneyINR(data.eps), infoTerm: 'EPS' });
  if (data.revenue != null) fundItems.push({ icon: Layers, label: 'Revenue', value: formatLargeNumber(data.revenue), infoTerm: 'Revenue' });
  if (data.dividendYield != null && data.dividendYield > 0) fundItems.push({ icon: Target, label: 'Div Yield', value: `${(data.dividendYield * 100).toFixed(2)}%`, infoTerm: 'Dividend Yield' });
  if (data.volume != null) fundItems.push({ icon: Activity, label: 'Volume', value: data.volume.toLocaleString('en-IN') });
  if (data.avgVolume != null) fundItems.push({ icon: Layers, label: 'Avg Volume', value: data.avgVolume.toLocaleString('en-IN') });
  if (data.high52w != null) fundItems.push({ icon: TrendingUp, label: '52W High', value: formatMoneyINR(data.high52w) });
  if (data.low52w != null) fundItems.push({ icon: TrendingDown, label: '52W Low', value: formatMoneyINR(data.low52w) });
  if (data.beta != null) fundItems.push({ icon: Activity, label: 'Beta', value: data.beta.toFixed(2) });

  const mainContent = (
    <div className={`flex flex-col ${isMobile ? 'h-[100dvh]' : 'h-full'} bg-background`}>
      <div data-ad-safe-zone-top="stock-detail-header" className="flex items-center gap-3 px-4 pt-4 pb-2 safe-area-top">
        <button onClick={() => navigate(-1)} className="p-2 -ml-2 rounded-xl hover:bg-muted/30 active:scale-95 transition-transform">
          <ArrowLeft className="w-5 h-5 text-foreground" />
        </button>
        <StockLogo symbol={data.symbol} name={data.name} size="md" />
        <div className="flex-1 min-w-0">
          <h1 className="text-base font-bold text-foreground truncate">{data.name}</h1>
          <p className="text-[10px] text-muted-foreground/50 font-mono">{displayStockSymbol(data.yahooSymbol, data.symbol)} · {data.exchange}</p>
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
              id: data.yahooSymbol || data.symbol,
              name: data.name,
              priceText: formatMoneyINR(data.price),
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
              value={data.price}
              cacheKey={`stock:${data.yahooSymbol || data.symbol}`}
              format={v => formatMoneyINR(v)}
              className="font-mono text-[32px] font-bold tracking-tight text-foreground"
            />
          </div>
          <div className="flex items-center gap-2 mt-1">
            <span className={`flex items-center gap-0.5 text-sm font-mono font-semibold ${isUp ? 'text-gain' : 'text-loss'}`}>
              {isUp ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
              <AnimatedNumber
                value={Math.abs(data.change)}
                format={v => `${isUp ? '+' : ''}${formatMoneyINR(v)}`}
                className=""
              />
            </span>
            <span className={`text-xs font-mono font-semibold px-2 py-0.5 rounded-full ${
              isUp ? 'bg-gain/10 text-gain' : 'bg-loss/10 text-loss'
            }`}>
              <AnimatedNumber
                value={data.changePercent}
                format={v => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`}
                className=""
              />
            </span>
          </div>
        </div>

        {/* Banner between the price summary header and the chart/detail content. */}
        <div className="px-4"><BannerAdSlot placement="stock_detail_top" /></div>

        {/* Candlestick Chart with Indicators */}
        <StockChart
          candles={chartCandles}
          timeframe={chartTf}
          onTimeframeChange={handleTimeframeChange}
          onOpenFullChart={openFullChart}
          yahooSymbol={data.yahooSymbol}
          marketRegion={isIndianSymbol(data.yahooSymbol) ? 'IN' : 'US'}
        />

        {/* Sticky Groww-style tab bar */}
        <StockDetailTabBar
          tabs={[
            { id: 'ai', label: 'AI Insights' },
            { id: 'technicals', label: 'Technicals' },
            { id: 'overview', label: 'Overview' },
          ] as StockDetailTab[]}
          activeId={activeTab}
          onChange={setActiveTab}
        />

        <div className="pt-3 animate-fade-in" key={activeTab}>
        {activeTab === 'overview' && (<>
        {/* Today's Range Bar */}
        {data.dayHigh != null && data.dayLow != null && data.dayHigh > data.dayLow && (
          <div className="px-4 pb-3">
            <div className="rounded-2xl bg-card/40 p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">Today's Range</p>
                <span className="text-[10px] font-mono text-muted-foreground/60">
                  {(((data.dayHigh - data.dayLow) / data.dayLow) * 100).toFixed(2)}%
                </span>
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between text-[10px] font-mono">
                  <span className="text-loss">{formatMoneyINR(data.dayLow)}</span>
                  <span className="text-gain">{formatMoneyINR(data.dayHigh)}</span>
                </div>
                <div className="relative h-2 rounded-full bg-muted/30 overflow-hidden">
                  <div
                    className="absolute top-0 left-0 h-full rounded-full bg-gradient-to-r from-loss/60 via-warning/60 to-gain/60"
                    style={{ width: `${Math.min(100, Math.max(0, ((data.price - data.dayLow) / (data.dayHigh - data.dayLow)) * 100))}%` }}
                  />
                  <div
                    className="absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-foreground border-2 border-background shadow-md"
                    style={{ left: `${Math.min(97, Math.max(3, ((data.price - data.dayLow) / (data.dayHigh - data.dayLow)) * 100))}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 52-Week Range Bar */}
        {data.high52w != null && data.low52w != null && (
          <div className="px-4 pb-4">
            <div className="rounded-2xl bg-card/40 p-4 space-y-2.5">
              <p className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">52-Week Range</p>
              <div className="space-y-1.5">
                <div className="flex justify-between text-[10px] font-mono text-muted-foreground/60">
                  <span>{formatMoneyINR(data.low52w)}</span>
                  <span>{formatMoneyINR(data.high52w)}</span>
                </div>
                <div className="relative h-2 rounded-full bg-muted/30 overflow-hidden">
                  <div
                    className="absolute top-0 left-0 h-full rounded-full bg-gradient-to-r from-loss/60 via-warning/60 to-gain/60"
                    style={{ width: `${Math.min(100, Math.max(0, ((data.price - data.low52w) / (data.high52w - data.low52w)) * 100))}%` }}
                  />
                  <div
                    className="absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-foreground border-2 border-background shadow-md"
                    style={{ left: `${Math.min(97, Math.max(3, ((data.price - data.low52w) / (data.high52w - data.low52w)) * 100))}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Sector / Industry */}
        {(data.sector || data.industry) && (
          <div className="px-4 pb-4">
            <div className="rounded-2xl bg-card/40 p-4 space-y-2">
              {data.sector && (
                <div className="flex justify-between">
                  <span className="text-[10px] text-muted-foreground/50 uppercase tracking-wider">Sector</span>
                  <span className="text-xs font-semibold text-foreground/80">{data.sector}</span>
                </div>
              )}
              {data.industry && (
                <div className="flex justify-between">
                  <span className="text-[10px] text-muted-foreground/50 uppercase tracking-wider">Industry</span>
                  <span className="text-xs font-semibold text-foreground/80">{data.industry}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Native ad ~30% into Overview content (after sector/industry, before fundamentals) */}
        <div className="px-4 pb-4"><NativeAdSlot placement="stock_overview" /></div>

        {/* Company Fundamentals */}
        {fundItems.length > 0 && (
          <div ref={fundamentalsRef} className="px-4 pb-5 scroll-mt-20">
            <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider mb-3 px-1">Fundamentals</p>
            <div className="grid grid-cols-2 gap-2.5">
              {fundItems.map((item) => (
                <FundCard key={item.label} icon={item.icon} label={item.label} value={item.value} infoTerm={item.infoTerm} />
              ))}
            </div>
          </div>
        )}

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
              yahooSymbol={data.yahooSymbol}
              timeframe={TF_MAP[chartTf] || 'SD_1D'}
              marketRegion={isIndianSymbol(data.yahooSymbol) ? 'IN' : 'US'}
              lastCandle={chartCandles[chartCandles.length - 1]}
              adSlot={<NativeAdSlot placement="stock_technicals" />}
            />
          </div>
        )}


        {activeTab === 'ai' && (
          <div className="px-4 pb-5 space-y-4">
            <AISignals symbol={data.symbol} yahooSymbol={data.yahooSymbol} timeframe={TF_MAP[chartTf] || 'SD_1D'} guidedTour={isGuidedTourStep} />
            <NativeAdSlot placement="ai_insight_stock" />
          </div>
        )}

        <AssetResearchNotes
          asset={{
            name: data.name,
            symbol: displayStockSymbol(data.yahooSymbol, data.symbol),
            kind: 'stock',
            sector: data.sector,
            region: isIndianSymbol(data.yahooSymbol) ? 'india' : 'us',
            exchange: data.exchange,
            price: data.price,
            currency: getActiveCurrency(),
            changePct: data.changePercent,
            dayHigh: data.dayHigh,
            dayLow: data.dayLow,
            weekHigh52: data.high52w,
            weekLow52: data.low52w,
            volume: data.volume,
            marketCap: data.marketCap,
            peRatio: data.peRatio,
            dividendYield: data.dividendYield != null ? data.dividendYield * 100 : undefined,
          }}
        />

        <DiscoverMoreStocks currentSymbol={data.yahooSymbol} currentSector={data.sector} />
        </div>
      </div>

      {/* Sticky Bottom Actions — hidden for untradeable assets (indices, metals) */}
      {!isUntradeable(data.symbol, data.yahooSymbol) && (
        <div data-ad-safe-zone className="fixed bottom-0 left-0 right-0 z-30 bg-background/80 backdrop-blur-xl border-t border-border/20 safe-area-bottom">
          <div className={`grid gap-2.5 p-3.5 max-w-md mx-auto lg:max-w-none lg:mx-0 lg:px-4 ${METAL_SYMBOLS.has((data.yahooSymbol || '').toUpperCase()) ? 'grid-cols-2 lg:grid-cols-2' : 'grid-cols-[0.72fr_1fr_1fr] lg:grid-cols-3'}`}>
            {!METAL_SYMBOLS.has((data.yahooSymbol || '').toUpperCase()) && (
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
        symbol={data.symbol}
        yahooSymbol={data.yahooSymbol}
        price={data.price}
        stockName={data.name}
      />

      <SipCreateModal
        open={sipOpen}
        onClose={() => setSipOpen(false)}
        defaultAssetType="stock"
        defaultSymbol={data.symbol}
        defaultMarketRegion={isIndianSymbol(data.yahooSymbol) ? 'IN' : 'US'}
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
        <p className="text-[9px] text-muted-foreground/50 uppercase tracking-wider font-semibold">{label}</p>
        {infoTerm && <InfoButton term={infoTerm} size={11} showLearningHint={false} />}
      </div>
      <p className={`${unavailable ? 'font-sans text-[10px] leading-snug text-muted-foreground/50' : 'font-mono text-sm font-bold text-foreground'}`}>{value}</p>
    </div>
  );
}

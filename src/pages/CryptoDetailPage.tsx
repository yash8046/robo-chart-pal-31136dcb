import { useEffect, useState, useRef, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useIsMobile } from '@/hooks/use-mobile';
import DesktopLayout from '@/components/DesktopLayout';
import { ArrowLeft, TrendingUp, TrendingDown, BarChart3, Activity, ArrowUpRight, ArrowDownRight, Repeat, DollarSign, Layers, Maximize2, CandlestickChart, ChevronDown, Share2, Bookmark, BookmarkCheck } from 'lucide-react';
import { shareAsset } from '@/lib/shareAsset';
import { toast } from 'sonner';
import { createChart, ColorType, IChartApi, CandlestickSeries, HistogramSeries, LineSeries, AreaSeries } from 'lightweight-charts';
import CryptoLogo from '@/components/CryptoLogo';
import { useCryptoStore, CRYPTO_PAIRS } from '@/stores/cryptoStore';
import { useCryptoData } from '@/hooks/useCryptoData';
import { fetchKlines } from '@/lib/binanceApi';
import { useLiveCryptoPrice } from '@/hooks/useLivePrice';
import { formatPrice, formatCompactINR as formatCompactINR_central } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import AnimatedNumber from '@/components/AnimatedNumber';
import CryptoAISignals from '@/components/CryptoAISignals';
import CryptoTradeBottomSheet from '@/components/CryptoTradeBottomSheet';
import SipCreateModal from '@/components/SipCreateModal';
import { calcRSI, calcMACD, calcBollingerBands, calcEMA, calcSMA } from '@/lib/technicalIndicators';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { trackCryptoView, updateRecentlyViewedCrypto } from '@/lib/recentlyViewedCrypto';
import { StockDetailTabBar, type StockDetailTab } from '@/components/StockDetailTabBar';
import { CryptoDetailTechnicals } from '@/components/CryptoDetailTechnicals';
import { CryptoDetailFundamentals } from '@/components/CryptoDetailFundamentals';
import { setActiveAiContext, clearActiveAiContext } from '@/lib/localAiNotifications';
import NativeAdSlot from '@/components/ads/NativeAdSlot';
import BannerAdSlot from '@/components/ads/BannerAdSlot';
import { DiscoverMoreCrypto } from '@/components/DiscoverMore';
import AssetResearchNotes from '@/components/AssetResearchNotes';

type IndicatorKey = 'sma20' | 'ema12' | 'rsi' | 'macd' | 'bollinger';

// Each entry is { label shown in UI, value sent to Binance /klines }. The 5Y
// preset reuses Binance's monthly interval (max 500 candles ≈ 40+ yrs) so users
// can zoom out beyond the previous 1M ceiling and see a multi-year structural view.
const INTERVALS: { label: string; value: string }[] = [
  { label: '1m', value: '1m' }, { label: '3m', value: '3m' }, { label: '5m', value: '5m' },
  { label: '15m', value: '15m' }, { label: '30m', value: '30m' }, { label: '1h', value: '1h' },
  { label: '2h', value: '2h' }, { label: '4h', value: '4h' }, { label: '6h', value: '6h' },
  { label: '8h', value: '8h' }, { label: '12h', value: '12h' }, { label: '1d', value: '1d' },
  { label: '3d', value: '3d' }, { label: '1w', value: '1w' }, { label: '1M', value: '1M' },
  { label: '5Y', value: '1M' },
];

function formatCompactINR(val: number) {
  return formatCompactINR_central(val);
}

function CryptoChartPanel({ pair, interval, onIntervalChange, onOpenFullChart }: {
  pair: string; interval: string; onIntervalChange: (i: string) => void; onOpenFullChart: () => void;
}) {
  const { candles } = useCryptoData(pair, interval);
  const { usdToInr } = useCryptoStore(useShallow((s) => ({ usdToInr: s.usdToInr })));
  const activeCcy = useActiveCurrency();
  // Crypto prices come from Binance in USD. Convert to INR ONLY when the user's
  // active display currency is INR. Global / US users see raw USD prices.
  const displayMul = activeCcy === 'USD' ? 1 : usdToInr;
  const priceSym = activeCcy === 'USD' ? '$' : '₹';
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const indicatorRef = useRef<Map<string, any>>(new Map());
  const [chartMode, setChartMode] = useState<'candle' | 'line'>('candle');
  const [chartMenuOpen, setChartMenuOpen] = useState(false);

  useEffect(() => {
    if (!containerRef.current || !candles.length) return;
    if (chartRef.current) {
      chartRef.current.remove();
      chartRef.current = null;
      indicatorRef.current.clear();
    }
    const isLight = !document.documentElement.classList.contains('dark');
    const textColor = isLight ? 'rgba(15,23,42,0.6)' : 'rgba(255,255,255,0.4)';
    const gridColor = isLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.03)';
    const chart = createChart(containerRef.current, {
      width: containerRef.current.clientWidth,
      height: 280,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor, fontSize: 10 },
      grid: { vertLines: { color: gridColor }, horzLines: { color: gridColor } },
      crosshair: { mode: 0 },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.1, bottom: 0.2 } },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false },
      localization: {
        priceFormatter: (p: number) => priceSym + p.toLocaleString(activeCcy === 'USD' ? 'en-US' : 'en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      },
      handleScroll: { vertTouchDrag: false },
    });

    chartRef.current = chart;

    if (chartMode === 'candle') {
      const candleSeries = chart.addSeries(CandlestickSeries, {
        upColor: 'hsl(142, 71%, 45%)', downColor: 'hsl(0, 84%, 60%)',
        borderUpColor: 'hsl(142, 71%, 45%)', borderDownColor: 'hsl(0, 84%, 60%)',
        wickUpColor: 'hsl(142, 71%, 45%)', wickDownColor: 'hsl(0, 84%, 60%)',
      });
      candleSeries.setData(candles.map(c => ({
        time: c.time as any,
        open: c.open * displayMul, high: c.high * displayMul,
        low: c.low * displayMul, close: c.close * displayMul,
      })));
    } else {
      const areaSeries = chart.addSeries(AreaSeries, {
        lineColor: 'hsl(217, 91%, 60%)',
        topColor: 'hsla(217, 91%, 60%, 0.28)',
        bottomColor: 'hsla(217, 91%, 60%, 0)',
        lineWidth: 2,
      });
      areaSeries.setData(candles.map(c => ({
        time: c.time as any,
        value: c.close * displayMul,
      })));
    }


    const volSeries = chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: 'vol' });
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });
    volSeries.setData(candles.map(c => ({
      time: c.time as any, value: c.volume,
      color: c.close >= c.open ? 'rgba(34,197,94,0.15)' : 'rgba(239,68,68,0.15)',
    })));

    chart.timeScale().fitContent();

    const onResize = () => {
      if (containerRef.current && chartRef.current) {
        try { chartRef.current.applyOptions({ width: containerRef.current.clientWidth }); } catch {}
      }
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      try { chart.remove(); } catch {}
      chartRef.current = null;
      indicatorRef.current.clear();
    };
  }, [candles, displayMul, priceSym, activeCcy, chartMode]);


  return (
    <div className="mx-4 mb-4 rounded-2xl bg-card/40 overflow-hidden">
      <div className="flex items-center justify-between px-3 pt-3 pb-2">
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto scrollbar-thin pr-2">
          {INTERVALS.map(tf => (
            <button key={tf.label} onClick={() => onIntervalChange(tf.value)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-all border ${
                interval === tf.value
                  ? 'bg-primary/40 backdrop-blur-md border-primary/60 text-primary shadow-[inset_0_1px_0_hsl(0_0%_100%/0.14)]'
                  : 'border-transparent text-muted-foreground/60 hover:bg-muted/20'
              }`}>{tf.label.toUpperCase()}</button>
          ))}
        </div>
        <div className="flex flex-shrink-0 items-center gap-1">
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
          <button type="button" onClick={onOpenFullChart} className="h-8 w-8 rounded-lg flex items-center justify-center text-muted-foreground/70 hover:bg-muted/20 hover:text-foreground active:scale-95 transition-all" aria-label="Open full chart">
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      <div ref={containerRef} className="w-full touch-pan-x" style={{ height: 280, overscrollBehavior: 'contain' }} />
    </div>
  );
}

interface Stats {
  lastPrice: number;
  changePct: number;
  high: number;
  low: number;
  volume: number;
  quoteVolume: number;
}

export default function CryptoDetailPage() {
  const { pair: routePair } = useParams<{ pair: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { setSelectedPair, usdToInr, loadExchangeRate } = useCryptoStore(useShallow((s) => ({ setSelectedPair: s.setSelectedPair, usdToInr: s.usdToInr, loadExchangeRate: s.loadExchangeRate })));
  const [stats, setStats] = useState<Stats | null>(null);
  const [range52w, setRange52w] = useState<{ high: number; low: number } | null>(null);
  const [interval, setInterval] = useState('1m');
  const [sipOpen, setSipOpen] = useState(false);
  const [tradeSheet, setTradeSheet] = useState<{ open: boolean; side: 'buy' | 'sell' }>({ open: false, side: 'buy' });
  const { awardXP: awardPageXP, trackFeatureUse } = useGamificationContext();
  const viewTrackedRef = useRef(false);
  const fundamentalsRef = useRef<HTMLDivElement>(null);

  const pair = routePair || 'BTCUSDT';
  const pairInfo = CRYPTO_PAIRS.find(p => p.symbol === pair);

  // Tabs — mirror the stock detail experience. Default to AI Insights on
  // every fresh open of a pair. Session-only memory within the page mount.
  const initialTabFromQuery = (() => {
    if (typeof window === 'undefined') return null;
    const p = new URLSearchParams(location.search);
    const t = p.get('tab');
    return t === 'overview' || t === 'technicals' || t === 'ai' || t === 'fundamentals' ? t : null;
  })();
  const [activeTab, setActiveTab] = useState<string>(initialTabFromQuery || 'ai');
  useEffect(() => { setActiveTab(initialTabFromQuery || 'ai'); /* eslint-disable-next-line */ }, [pair]);
  useEffect(() => {
    if (!pair) return;
    setActiveAiContext({ assetType: 'crypto', symbol: pair, tab: activeTab });
    return () => { clearActiveAiContext(); };
  }, [pair, activeTab]);

  // ── Favorites (shared key with CryptoWatchlist) ──
  const FAV_KEY = 'crypto-watchlist-favorites';
  const readFavs = (): string[] => {
    try { const v = localStorage.getItem(FAV_KEY); if (v) return JSON.parse(v); } catch {}
    return ['BTCUSDT', 'ETHUSDT', 'BNBUSDT', 'SOLUSDT', 'XRPUSDT', 'DOGEUSDT'];
  };
  const [favorites, setFavorites] = useState<string[]>(readFavs);
  const isFav = favorites.includes(pair);
  const toggleFav = () => {
    const next = isFav ? favorites.filter(s => s !== pair) : [...favorites, pair];
    setFavorites(next);
    try { localStorage.setItem(FAV_KEY, JSON.stringify(next)); } catch {}
    toast.success(isFav ? `${pairInfo?.label || pair} removed from watchlist` : `${pairInfo?.label || pair} added to watchlist`);
  };
  useEffect(() => {
    setSelectedPair(pair);
    loadExchangeRate();
  }, [pair]);

  // Track VIEW_STOCK_DETAIL for gamification (once per pair visit)
  useEffect(() => {
    if (pair && !viewTrackedRef.current) {
      viewTrackedRef.current = true;
      awardPageXP('VIEW_STOCK_DETAIL').catch(() => {});
      trackFeatureUse('crypto_views').catch(() => {});
      trackCryptoView({
        symbol: pair,
        name: pairInfo?.label || pair,
        baseAsset: pairInfo?.baseAsset || pair.replace(/USDT$/, ''),
      });
    }
    return () => { viewTrackedRef.current = false; };
  }, [pair, pairInfo, awardPageXP, trackFeatureUse]);

  // Live price + 24h stats: single subscription to the centralized live
  // market store (fed by the ONE Binance WebSocket in liveMarketBootstrap).
  const liveQuote = useLiveCryptoPrice(pair);
  useEffect(() => {
    if (!liveQuote) return;
    setStats({
      lastPrice: liveQuote.price,
      changePct: liveQuote.changePct,
      high: liveQuote.high ?? 0,
      low: liveQuote.low ?? 0,
      volume: liveQuote.volume ?? 0,
      quoteVolume: liveQuote.quoteVolume ?? 0,
    });
    updateRecentlyViewedCrypto({
      symbol: pair,
      name: pairInfo?.label || pair,
      baseAsset: pairInfo?.baseAsset || pair.replace(/USDT$/, ''),
      price: liveQuote.price,
      changePercent: liveQuote.changePct,
    });
  }, [liveQuote, pair, pairInfo]);

  // 52-week high/low from weekly candles
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const weekly = await fetchKlines(pair, '1w', 52);
        if (!mounted || !weekly.length) return;
        const high = Math.max(...weekly.map((c) => c.high));
        const low = Math.min(...weekly.map((c) => c.low));
        setRange52w({ high, low });
      } catch (e) {
        console.warn('52w range fetch error:', e);
      }
    })();
    return () => { mounted = false; };
  }, [pair, usdToInr]);

  useEffect(() => {
    if ((location.state as { focus?: string } | null)?.focus === 'fundamentals') {
      setActiveTab('fundamentals');
    }
  }, [location.state]);

  const isUp = stats ? stats.changePct >= 0 : false;

  const fundItems = useMemo(() => {
    if (!stats) return [];
    return [
      { icon: TrendingUp, label: '24h High', value: formatCompactINR(stats.high) },
      { icon: TrendingDown, label: '24h Low', value: formatCompactINR(stats.low) },
      { icon: Activity, label: 'Volume', value: `${stats.volume.toLocaleString('en-IN', { maximumFractionDigits: 0 })} ${pairInfo?.baseAsset || ''}` },
      { icon: Layers, label: 'Quote Vol', value: formatPrice(stats.quoteVolume, 'USD') },
      { icon: DollarSign, label: 'Last Price', value: formatPrice(stats.lastPrice, 'USD') },
      { icon: BarChart3, label: '24h Change', value: `${stats.changePct >= 0 ? '+' : ''}${stats.changePct.toFixed(2)}%` },
    ];
  }, [stats, pairInfo]);

  const isMobile = useIsMobile();

  const content = (
    <div className="flex flex-col h-[100dvh] bg-background">
      {/* Header */}
      <div data-ad-safe-zone-top="crypto-detail-header" className="flex items-center gap-3 px-4 pt-4 pb-2 safe-area-top">
        <button onClick={() => navigate(-1)} className="p-2 -ml-2 rounded-xl hover:bg-muted/30 active:scale-95 transition-transform">
          <ArrowLeft className="w-5 h-5 text-foreground" />
        </button>
        <CryptoLogo baseAsset={pairInfo?.baseAsset || pair.replace(/USDT$/, '')} size={36} />
        <div className="flex-1 min-w-0">
          <h1 className="text-base font-bold text-foreground truncate">{pairInfo?.label || pair}</h1>
          <p className="text-[10px] text-muted-foreground/50 font-mono">{pairInfo?.baseAsset || pair} · Crypto spot</p>
        </div>
        <button
          onClick={toggleFav}
          className="w-10 h-10 rounded-xl flex items-center justify-center active:scale-90 transition-all"
          style={{
            background: isFav
              ? 'linear-gradient(135deg, hsl(var(--primary) / 0.2) 0%, hsl(var(--primary) / 0.08) 100%)'
              : 'hsl(0 0% 100% / 0.04)',
            border: isFav
              ? '1px solid hsl(var(--primary) / 0.4)'
              : '1px solid hsl(0 0% 100% / 0.08)',
            backdropFilter: 'blur(12px)',
            boxShadow: isFav ? '0 0 16px -4px hsl(var(--primary) / 0.5)' : 'none',
          }}
          title={isFav ? 'Remove from watchlist' : 'Add to watchlist'}
          aria-label={isFav ? 'Remove from watchlist' : 'Add to watchlist'}
        >
          {isFav ? (
            <BookmarkCheck className="w-4.5 h-4.5 text-primary" style={{ filter: 'drop-shadow(0 0 6px hsl(var(--primary) / 0.6))' }} />
          ) : (
            <Bookmark className="w-4.5 h-4.5 text-muted-foreground" />
          )}
        </button>
        <button
          onClick={() =>
            shareAsset({
              kind: 'crypto',
              id: pair,
              name: pairInfo?.label || pair,
              priceText: stats ? formatPrice(stats.lastPrice, 'USD') : undefined,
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

      <div className="flex-1 overflow-y-auto pb-28">
        {/* Price Hero */}
        <div className="px-5 pt-3 pb-4">
          <div className="flex items-baseline gap-3">
            <AnimatedNumber
              value={stats?.lastPrice || 0}
              cacheKey={`crypto:${pair}`}
              format={v => formatPrice(v, 'USD')}
              className="font-mono text-[32px] font-bold tracking-tight text-foreground"
            />
          </div>
          {stats && (
            <div className="flex items-center gap-2 mt-1">
              <span className={`text-xs font-mono font-semibold px-2 py-0.5 rounded-full flex items-center gap-0.5 ${isUp ? 'bg-gain/10 text-gain' : 'bg-loss/10 text-loss'}`}>
                {isUp ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                {stats.changePct >= 0 ? '+' : ''}{stats.changePct.toFixed(2)}%
              </span>
              <span className="text-[10px] text-muted-foreground/50 font-mono">24h</span>
            </div>
          )}
        </div>

        {/* Banner between the price summary and the chart/detail content. */}
        <div className="px-4"><BannerAdSlot placement="crypto_detail_top" /></div>

        {/* Chart with indicators */}
        <CryptoChartPanel
          pair={pair}
          interval={interval}
          onIntervalChange={setInterval}
          onOpenFullChart={() => navigate('/charts', { state: { mode: 'crypto', symbol: pair } })}
        />

        {/* Sticky tab bar (mirrors StockDetailPage) */}
        <StockDetailTabBar
          tabs={[
            { id: 'ai', label: 'AI Insights' },
            { id: 'technicals', label: 'Technicals' },
            { id: 'fundamentals', label: 'Fundamentals' },
            { id: 'overview', label: 'Overview' },
          ] as StockDetailTab[]}
          activeId={activeTab}
          onChange={setActiveTab}
        />

        <div className="pt-3 animate-fade-in" key={activeTab}>
          {activeTab === 'ai' && (
            <div className="px-4 pb-5 space-y-4">
              <CryptoAISignals />
              <NativeAdSlot placement="ai_insight_crypto" />
            </div>
          )}

          {activeTab === 'technicals' && (
            <div className="px-4 pb-5 space-y-4">
              <CryptoDetailTechnicals pair={pair} interval={interval} adSlot={<NativeAdSlot placement="crypto_technicals" />} />
            </div>
          )}

          {activeTab === 'fundamentals' && (
            <div ref={fundamentalsRef} className="px-4 pb-5 scroll-mt-20">
              <CryptoDetailFundamentals
                pair={pair}
                baseAsset={pairInfo?.baseAsset || pair.replace(/USDT$/, '')}
                lastPrice={stats?.lastPrice}
                changePct={stats?.changePct}
                high24h={stats?.high}
                low24h={stats?.low}
                volume={stats?.volume}
                quoteVolume={stats?.quoteVolume}
                weekHigh52={range52w?.high}
                weekLow52={range52w?.low}
              />
            </div>
          )}

          {activeTab === 'overview' && (
            <>
              {/* 24h Range Bar */}
              {stats && stats.high > stats.low && (
                <div className="px-4 pt-3 pb-2">
                  <div className="rounded-2xl bg-card/40 p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <p className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">24h Range</p>
                      <span className="text-[10px] font-mono text-muted-foreground/60">
                        {(((stats.high - stats.low) / stats.low) * 100).toFixed(2)}%
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-[10px] font-mono">
                        <span className="text-loss">{formatPrice(stats.low, 'USD')}</span>
                        <span className="text-gain">{formatPrice(stats.high, 'USD')}</span>
                      </div>
                      <div className="relative h-2 rounded-full bg-muted/30 overflow-hidden">
                        <div
                          className="absolute top-0 left-0 h-full rounded-full bg-gradient-to-r from-loss/60 via-warning/60 to-gain/60"
                          style={{ width: `${Math.min(100, Math.max(0, ((stats.lastPrice - stats.low) / (stats.high - stats.low)) * 100))}%` }}
                        />
                        <div
                          className="absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-foreground border-2 border-background shadow-md"
                          style={{ left: `${Math.min(97, Math.max(3, ((stats.lastPrice - stats.low) / (stats.high - stats.low)) * 100))}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Native ad in Crypto Overview (~30% into content) */}
              <div className="px-4 pb-3"><NativeAdSlot placement="crypto_overview" /></div>

              {/* 52-Week Range Bar */}
              {stats && range52w && range52w.high > range52w.low && (
                <div className="px-4 pb-3">
                  <div className="rounded-2xl bg-card/40 p-4 space-y-2.5">
                    <p className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">52-Week Range</p>
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-[10px] font-mono text-muted-foreground/60">
                        <span>{formatPrice(range52w.low, 'USD')}</span>
                        <span>{formatPrice(range52w.high, 'USD')}</span>
                      </div>
                      <div className="relative h-2 rounded-full bg-muted/30 overflow-hidden">
                        <div
                          className="absolute top-0 left-0 h-full rounded-full bg-gradient-to-r from-loss/60 via-warning/60 to-gain/60"
                          style={{ width: `${Math.min(100, Math.max(0, ((stats.lastPrice - range52w.low) / (range52w.high - range52w.low)) * 100))}%` }}
                        />
                        <div
                          className="absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-foreground border-2 border-background shadow-md"
                          style={{ left: `${Math.min(97, Math.max(3, ((stats.lastPrice - range52w.low) / (range52w.high - range52w.low)) * 100))}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Quick market stats */}
              <div className="px-4 pb-5">
                <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider mb-3 px-1">Market Stats</p>
                {fundItems.length > 0 ? (
                  <div className="grid grid-cols-2 gap-2.5">
                    {fundItems.map((item) => (
                      <div key={item.label} className="rounded-2xl bg-card/40 p-3.5 space-y-1.5">
                        <div className="flex items-center gap-1.5">
                          <item.icon className="w-3 h-3 text-muted-foreground/40" />
                          <p className="text-[9px] text-muted-foreground/50 uppercase tracking-wider font-semibold">{item.label}</p>
                        </div>
                        <p className="font-mono text-sm font-bold text-foreground">{item.value}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-2xl bg-card/40 p-6 text-center">
                    <p className="text-xs text-muted-foreground/50">Loading market data…</p>
                  </div>
                )}
              </div>
            </>
          )}

          <AssetResearchNotes
            asset={{
              name: pairInfo?.label || pair,
              symbol: pairInfo?.baseAsset || pair.replace(/USDT$/, ''),
              kind: 'crypto',
              region: 'global',
              exchange: 'global crypto spot markets',
              price: stats?.lastPrice,
              currency: 'USD',
              changePct: stats?.changePct,
              dayHigh: stats?.high || undefined,
              dayLow: stats?.low || undefined,
              weekHigh52: range52w?.high,
              weekLow52: range52w?.low,
              volume: stats?.volume || undefined,
            }}
          />

          <DiscoverMoreCrypto currentPair={pair} />
        </div>


        {/* Trade panel is opened as bottom sheet via Buy/Sell buttons (see below) */}
      </div>

      {/* Sticky Bottom Actions — z-30 so Drawer popups (z-50) overlay this */}
      <div data-ad-safe-zone className="fixed bottom-0 left-0 right-0 z-30 bg-background/80 backdrop-blur-xl border-t border-border/20 safe-area-bottom">
        <div className="flex gap-2.5 p-3.5 max-w-md mx-auto">
          <button
            onClick={() => setSipOpen(true)}
            className="h-[52px] px-5 rounded-2xl text-sm font-bold flex items-center justify-center gap-1.5 bg-gradient-to-r from-primary to-blue-500 text-white shadow-lg shadow-primary/20 active:scale-[0.97] transition-transform"
          >
            <Repeat className="w-4 h-4" />
            SIP
          </button>
          <button
            onClick={() => setTradeSheet({ open: true, side: 'sell' })}
            className="flex-1 h-[52px] rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-gradient-to-r from-loss to-rose-500 text-white shadow-lg shadow-loss/20 active:scale-[0.97] transition-transform"
          >
            <TrendingDown className="w-4 h-4" />
            Sell
          </button>
          <button
            onClick={() => setTradeSheet({ open: true, side: 'buy' })}
            className="flex-1 h-[52px] rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-gradient-to-r from-gain to-emerald-500 text-white shadow-lg shadow-gain/20 active:scale-[0.97] transition-transform"
          >
            <TrendingUp className="w-4 h-4" />
            Buy
          </button>
        </div>
      </div>

      <CryptoTradeBottomSheet
        open={tradeSheet.open}
        onClose={() => setTradeSheet(s => ({ ...s, open: false }))}
        side={tradeSheet.side}
        pair={pair}
        priceUsd={stats ? stats.lastPrice : 0}
        cryptoName={pairInfo?.label || pair}
        baseAsset={pairInfo?.baseAsset || pair.replace(/USDT$/, '')}
      />

      <SipCreateModal
        open={sipOpen}
        onClose={() => setSipOpen(false)}
        defaultAssetType="crypto"
        defaultSymbol={pair}
      />
    </div>
  );

  if (!isMobile) return <DesktopLayout hideSidebar hideBackButton>{content}</DesktopLayout>;
  return content;
}

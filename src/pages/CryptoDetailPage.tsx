import { useEffect, useState, useRef, useMemo } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useIsMobile } from '@/hooks/use-mobile';
import DesktopLayout from '@/components/DesktopLayout';
import { ArrowLeft, TrendingUp, TrendingDown, BarChart3, Activity, ArrowUpRight, ArrowDownRight, Repeat, DollarSign, Layers, Maximize2, CandlestickChart, Share2, Bookmark, BookmarkCheck } from 'lucide-react';
import { shareAsset } from '@/lib/shareAsset';
import { toast } from 'sonner';
import { createChart, ColorType, IChartApi, CandlestickSeries, HistogramSeries, LineSeries, AreaSeries } from 'lightweight-charts';
import CryptoLogo from '@/components/CryptoLogo';
import { useCryptoStore, CRYPTO_PAIRS } from '@/stores/cryptoStore';
import { useCryptoData } from '@/hooks/useCryptoData';
import { fetchAllTickers, fetchKlines } from '@/lib/binanceApi';
import { formatPrice, formatCompactINR as formatCompactINR_central } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import AnimatedNumber from '@/components/AnimatedNumber';
import CryptoAISignals from '@/components/CryptoAISignals';
import CryptoTradeBottomSheet from '@/components/CryptoTradeBottomSheet';
import SipCreateModal from '@/components/SipCreateModal';
import { calcRSI, calcMACD, calcBollingerBands, calcEMA, calcSMA } from '@/lib/technicalIndicators';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { trackCryptoView, updateRecentlyViewedCrypto } from '@/lib/recentlyViewedCrypto';

type IndicatorKey = 'sma20' | 'ema12' | 'rsi' | 'macd' | 'bollinger';

const INTERVALS = ['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M'] as const;

function formatCompactINR(val: number) {
  return formatCompactINR_central(val);
}

function CryptoChartPanel({ pair, interval, onIntervalChange, onOpenFullChart }: {
  pair: string; interval: string; onIntervalChange: (i: string) => void; onOpenFullChart: () => void;
}) {
  const { candles } = useCryptoData(pair, interval);
  const { usdToInr } = useCryptoStore();
  const activeCcy = useActiveCurrency();
  // Crypto prices come from Binance in USD. Convert to INR ONLY when the user's
  // active display currency is INR. Global / US users see raw USD prices.
  const displayMul = activeCcy === 'USD' ? 1 : usdToInr;
  const priceSym = activeCcy === 'USD' ? '$' : '₹';
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const indicatorRef = useRef<Map<string, any>>(new Map());
  const [activeIndicators, setActiveIndicators] = useState<Set<IndicatorKey>>(new Set());
  const [showMenu, setShowMenu] = useState(false);
  const [chartMode, setChartMode] = useState<'candle' | 'line'>('candle');
  const { awardXP } = useGamificationContext();


  const toggle = (key: IndicatorKey) => {
    setActiveIndicators(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else { next.add(key); awardXP('USE_INDICATOR').catch(() => {}); }
      return next;
    });
  };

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

    const closes = candles.map(c => c.close * displayMul);

    const times = candles.map(c => c.time);

    if (activeIndicators.has('sma20')) {
      const v = calcSMA(closes, 20);
      const s = chart.addSeries(LineSeries, { color: '#26c6da', lineWidth: 1 });
      s.setData(v.map((val, i) => ({ time: times[i + (closes.length - v.length)] as any, value: val })).filter(d => d.value !== undefined));
      indicatorRef.current.set('sma20', s);
    }
    if (activeIndicators.has('ema12')) {
      const v = calcEMA(closes, 12);
      const s = chart.addSeries(LineSeries, { color: '#f59e0b', lineWidth: 1 });
      s.setData(v.map((val, i) => ({ time: times[i + (closes.length - v.length)] as any, value: val })).filter(d => d.value !== undefined));
      indicatorRef.current.set('ema12', s);
    }
    if (activeIndicators.has('bollinger')) {
      const bb = calcBollingerBands(closes, 20, 2);
      const offset = closes.length - bb.length;
      const u = chart.addSeries(LineSeries, { color: 'rgba(59,130,246,0.5)', lineWidth: 1 });
      const l = chart.addSeries(LineSeries, { color: 'rgba(59,130,246,0.5)', lineWidth: 1 });
      u.setData(bb.map((b, i) => ({ time: times[i + offset] as any, value: b.upper })));
      l.setData(bb.map((b, i) => ({ time: times[i + offset] as any, value: b.lower })));
      indicatorRef.current.set('bb_u', u);
      indicatorRef.current.set('bb_l', l);
    }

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
  }, [candles, activeIndicators, displayMul, priceSym, activeCcy, chartMode]);

  const closes = candles.map(c => c.close * displayMul);

  const rsiVals = activeIndicators.has('rsi') ? calcRSI(closes, 14) : [];
  const macdData = activeIndicators.has('macd') ? calcMACD(closes) : null;
  const latestRSI = rsiVals.length ? rsiVals[rsiVals.length - 1] : null;

  const INDICATOR_OPTIONS: { key: IndicatorKey; label: string; color: string }[] = [
    { key: 'sma20', label: 'SMA (20)', color: '#26c6da' },
    { key: 'ema12', label: 'EMA (12)', color: '#f59e0b' },
    { key: 'rsi', label: 'RSI (14)', color: '#8b5cf6' },
    { key: 'macd', label: 'MACD', color: '#22c55e' },
    { key: 'bollinger', label: 'Bollinger', color: '#3b82f6' },
  ];

  return (
    <div className="mx-4 mb-4 rounded-2xl bg-card/40 overflow-hidden">
      <div className="flex items-center justify-between px-3 pt-3 pb-2">
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto scrollbar-thin pr-2">
          {INTERVALS.map(tf => (
            <button key={tf} onClick={() => onIntervalChange(tf)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-all border ${
                interval === tf
                  ? 'bg-primary/20 backdrop-blur-md border-primary/40 text-primary shadow-[inset_0_1px_0_hsl(0_0%_100%/0.12)]'
                  : 'border-transparent text-muted-foreground/60 hover:bg-muted/20'
              }`}>{tf.toUpperCase()}</button>
          ))}
        </div>
        <div className="flex flex-shrink-0 items-center gap-1">
          <div className="flex bg-muted/20 rounded-lg p-0.5">
            <button
              onClick={() => setChartMode('line')}
              className={`px-2 py-1 rounded-md text-[10px] font-semibold transition-all ${
                chartMode === 'line' ? 'bg-primary/15 text-primary' : 'text-muted-foreground/50 hover:text-foreground/70'
              }`}
              aria-label="Line chart"
            >
              <Activity className="w-3 h-3" />
            </button>
            <button
              onClick={() => setChartMode('candle')}
              className={`px-2 py-1 rounded-md text-[10px] font-semibold transition-all ${
                chartMode === 'candle' ? 'bg-primary/15 text-primary' : 'text-muted-foreground/50 hover:text-foreground/70'
              }`}
              aria-label="Candlestick chart"
            >
              <CandlestickChart className="w-3 h-3" />
            </button>
          </div>
          <button onClick={() => setShowMenu(!showMenu)}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10px] font-semibold transition-all ${
              activeIndicators.size > 0 ? 'bg-primary/10 text-primary' : 'text-muted-foreground/50 hover:bg-muted/20'
            }`}>
            <BarChart3 className="w-3 h-3" />
            <span className="hidden sm:inline">Indicators</span>
            {activeIndicators.size > 0 && (
              <span className="ml-0.5 text-[9px] bg-primary text-primary-foreground rounded-full w-4 h-4 flex items-center justify-center">{activeIndicators.size}</span>
            )}
          </button>
          <button type="button" onClick={onOpenFullChart} className="h-8 w-8 rounded-lg flex items-center justify-center text-muted-foreground/70 hover:bg-muted/20 hover:text-foreground active:scale-95 transition-all" aria-label="Open full chart">
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      {showMenu && (
        <div className="flex flex-wrap gap-1.5 px-3 pb-2">
          {INDICATOR_OPTIONS.map(ind => (
            <button key={ind.key} onClick={() => toggle(ind.key)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-semibold transition-all border ${
                activeIndicators.has(ind.key)
                  ? 'border-primary/30 bg-primary/10 text-foreground'
                  : 'border-border/20 text-muted-foreground/60 hover:bg-muted/10'
              }`}>
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: ind.color }} />
              {ind.label}
            </button>
          ))}
        </div>
      )}
      <div ref={containerRef} className="w-full touch-pan-x" style={{ height: 280, overscrollBehavior: 'contain' }} />
      {latestRSI !== null && (
        <div className="px-4 py-2 border-t border-border/10">
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-muted-foreground/50 font-semibold">RSI (14)</span>
            <span className={`text-xs font-mono font-bold ${latestRSI > 70 ? 'text-loss' : latestRSI < 30 ? 'text-gain' : 'text-foreground/60'}`}>
              {latestRSI.toFixed(1)}
              <span className="text-[9px] ml-1 text-muted-foreground/40">
                {latestRSI > 70 ? 'Overbought' : latestRSI < 30 ? 'Oversold' : 'Neutral'}
              </span>
            </span>
          </div>
        </div>
      )}
      {macdData && macdData.length > 0 && (
        <div className="px-4 py-2 border-t border-border/10">
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-muted-foreground/50 font-semibold">MACD</span>
            <span className={`text-xs font-mono font-bold ${macdData[macdData.length - 1]?.histogram >= 0 ? 'text-gain' : 'text-loss'}`}>
              {macdData[macdData.length - 1]?.histogram?.toFixed(2)}
            </span>
          </div>
        </div>
      )}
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
  const { setSelectedPair, usdToInr, loadExchangeRate } = useCryptoStore();
  const [stats, setStats] = useState<Stats | null>(null);
  const [range52w, setRange52w] = useState<{ high: number; low: number } | null>(null);
  const [interval, setInterval] = useState('1m');
  const [sipOpen, setSipOpen] = useState(false);
  const [tradeSheet, setTradeSheet] = useState<{ open: boolean; side: 'buy' | 'sell' }>({ open: false, side: 'buy' });
  const { awardXP: awardPageXP } = useGamificationContext();
  const viewTrackedRef = useRef(false);
  const fundamentalsRef = useRef<HTMLDivElement>(null);

  const pair = routePair || 'BTCUSDT';
  const pairInfo = CRYPTO_PAIRS.find(p => p.symbol === pair);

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
      trackCryptoView({
        symbol: pair,
        name: pairInfo?.label || pair,
        baseAsset: pairInfo?.baseAsset || pair.replace(/USDT$/, ''),
      });
    }
    return () => { viewTrackedRef.current = false; };
  }, [pair, pairInfo, awardPageXP]);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        const map = await fetchAllTickers([pair]);
        const t = map.get(pair.toUpperCase());
        if (!t || !mounted) return;
        setStats({
          lastPrice: parseFloat(t.lastPrice),
          changePct: parseFloat(t.priceChangePercent),
          high: parseFloat(t.highPrice),
          low: parseFloat(t.lowPrice),
          volume: parseFloat(t.volume),
          quoteVolume: parseFloat(t.quoteVolume),
        });
        updateRecentlyViewedCrypto({
          symbol: pair,
          name: pairInfo?.label || pair,
          baseAsset: pairInfo?.baseAsset || pair.replace(/USDT$/, ''),
          price: parseFloat(t.lastPrice),
          changePercent: parseFloat(t.priceChangePercent),
        });
      } catch (e) {
        console.warn('CryptoDetail fetch error:', e);
      }
    };
    load();
    const id = window.setInterval(load, 30_000);
    return () => { mounted = false; window.clearInterval(id); };
  }, [pair, pairInfo, usdToInr]);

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
    if (!stats || (location.state as { focus?: string } | null)?.focus !== 'fundamentals') return;
    window.requestAnimationFrame(() => {
      fundamentalsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, [stats, location.state]);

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
      <div className="flex items-center gap-3 px-4 pt-4 pb-2 safe-area-top">
        <button onClick={() => navigate(-1)} className="p-2 -ml-2 rounded-xl hover:bg-muted/30 active:scale-95 transition-transform">
          <ArrowLeft className="w-5 h-5 text-foreground" />
        </button>
        <CryptoLogo baseAsset={pairInfo?.baseAsset || pair.replace(/USDT$/, '')} size={36} />
        <div className="flex-1 min-w-0">
          <h1 className="text-base font-bold text-foreground truncate">{pairInfo?.label || pair}</h1>
          <p className="text-[10px] text-muted-foreground/50 font-mono">{pairInfo?.baseAsset || pair} · Binance</p>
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

        {/* Chart with indicators */}
        <CryptoChartPanel
          pair={pair}
          interval={interval}
          onIntervalChange={setInterval}
          onOpenFullChart={() => navigate('/charts', { state: { mode: 'crypto', symbol: pair } })}
        />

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

        {/* Fundamentals */}
        <div ref={fundamentalsRef} className="px-4 pb-5 scroll-mt-20">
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

        {/* AI Insight */}
        <div className="px-4 pb-5">
          <CryptoAISignals />
        </div>

        {/* Trade panel is opened as bottom sheet via Buy/Sell buttons (see below) */}
      </div>

      {/* Sticky Bottom Actions — z-30 so Drawer popups (z-50) overlay this */}
      <div className="fixed bottom-0 left-0 right-0 z-30 bg-background/80 backdrop-blur-xl border-t border-border/20 safe-area-bottom">
        <div className="flex gap-2.5 p-3.5 max-w-md mx-auto">
          <button
            onClick={() => setSipOpen(true)}
            className="h-[52px] px-5 rounded-2xl text-sm font-bold flex items-center justify-center gap-1.5 bg-gradient-to-br from-primary/40 to-blue-500/25 backdrop-blur-xl border border-primary/40 shadow-[inset_0_1px_0_hsl(0_0%_100%/0.18),0_8px_24px_-8px_hsl(var(--primary)/0.4)] text-white active:scale-[0.97] transition-transform"
          >
            <Repeat className="w-4 h-4" />
            SIP
          </button>
          <button
            onClick={() => setTradeSheet({ open: true, side: 'sell' })}
            className="flex-1 h-[52px] rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-gradient-to-br from-loss/40 to-rose-500/25 backdrop-blur-xl border border-loss/40 shadow-[inset_0_1px_0_hsl(0_0%_100%/0.18),0_8px_24px_-8px_hsl(var(--loss)/0.4)] text-white active:scale-[0.97] transition-transform"
          >
            <TrendingDown className="w-4 h-4" />
            Sell
          </button>
          <button
            onClick={() => setTradeSheet({ open: true, side: 'buy' })}
            className="flex-1 h-[52px] rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-gradient-to-br from-gain/40 to-emerald-500/25 backdrop-blur-xl border border-gain/40 shadow-[inset_0_1px_0_hsl(0_0%_100%/0.18),0_8px_24px_-8px_hsl(var(--gain)/0.4)] text-white active:scale-[0.97] transition-transform"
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

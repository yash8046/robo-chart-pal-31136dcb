import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, TrendingUp, TrendingDown, BarChart3, DollarSign, Activity, Building2, Target, ArrowUpRight, ArrowDownRight, CandlestickChart, Layers, ChevronDown, Repeat, Sparkles, Loader2, Shield, AlertTriangle, ChevronUp, Brain } from 'lucide-react';
import { createChart, ColorType, IChartApi, CandlestickSeries, HistogramSeries, LineSeries } from 'lightweight-charts';
import { useTradingStore } from '@/stores/tradingStore';
import { fetchYahooFinanceData, YahooCandle } from '@/lib/yahooFinance';
import { supabase } from '@/integrations/supabase/client';
import { getUsdToInrRate } from '@/lib/exchangeRate';
import { calcRSI, calcMACD, calcBollingerBands, calcEMA, calcSMA } from '@/lib/technicalIndicators';
import SipCreateModal from '@/components/SipCreateModal';
import TradeBottomSheet from '@/components/TradeBottomSheet';
import { useStockAIAnalysis } from '@/hooks/useStockAIAnalysis';
import { useRewardedAd } from '@/hooks/useRewardedAd';
import LowCreditsPopup from '@/components/LowCreditsPopup';
import CreditConfirmPopup from '@/components/CreditConfirmPopup';
import ConfidenceGauge from '@/components/ConfidenceGauge';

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
  high52w?: number;
  low52w?: number;
  sector?: string;
  industry?: string;
  volume?: number;
  avgVolume?: number;
  dividendYield?: number;
  beta?: number;
}

type IndicatorKey = 'sma20' | 'ema12' | 'rsi' | 'macd' | 'bollinger';

const TIMEFRAMES = ['1D', '1W', '1M', '1Y'] as const;
const TF_MAP: Record<string, string> = { '1D': '1D', '1W': '1W', '1M': '1D', '1Y': '1D' };

const INDIAN_INDICES = ['^NSEI', '^BSESN', '^NSEBANK'];
const isIndianSymbol = (y?: string) => !!y && (y.endsWith('.NS') || y.endsWith('.BO') || INDIAN_INDICES.includes(y));

function formatLargeNumber(n: number) {
  if (n >= 1e12) return `₹${(n / 1e12).toFixed(2)}T`;
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)}Cr`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(2)}L`;
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

/* ─── Candlestick Chart Component ─── */
function StockChart({ candles, timeframe, onTimeframeChange }: {
  candles: YahooCandle[];
  timeframe: string;
  onTimeframeChange: (tf: string) => void;
}) {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartApiRef = useRef<IChartApi | null>(null);
  const [activeIndicators, setActiveIndicators] = useState<Set<IndicatorKey>>(new Set());
  const [showIndicatorMenu, setShowIndicatorMenu] = useState(false);
  const indicatorSeriesRef = useRef<Map<string, any>>(new Map());

  const toggleIndicator = (key: IndicatorKey) => {
    setActiveIndicators(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  useEffect(() => {
    if (!chartContainerRef.current || !candles.length) return;

    // Cleanup previous
    if (chartApiRef.current) {
      chartApiRef.current.remove();
      chartApiRef.current = null;
      indicatorSeriesRef.current.clear();
    }

    const chart = createChart(chartContainerRef.current, {
      width: chartContainerRef.current.clientWidth,
      height: 280,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: 'rgba(255,255,255,0.4)',
        fontSize: 10,
      },
      grid: {
        vertLines: { color: 'rgba(255,255,255,0.03)' },
        horzLines: { color: 'rgba(255,255,255,0.03)' },
      },
      crosshair: { mode: 0 },
      rightPriceScale: {
        borderVisible: false,
        scaleMargins: { top: 0.1, bottom: 0.2 },
      },
      timeScale: {
        borderVisible: false,
        timeVisible: true,
        secondsVisible: false,
      },
      handleScroll: { vertTouchDrag: false },
    });

    chartApiRef.current = chart;

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: 'hsl(142, 71%, 45%)',
      downColor: 'hsl(0, 84%, 60%)',
      borderUpColor: 'hsl(142, 71%, 45%)',
      borderDownColor: 'hsl(0, 84%, 60%)',
      wickUpColor: 'hsl(142, 71%, 45%)',
      wickDownColor: 'hsl(0, 84%, 60%)',
    });

    const chartData = candles.map(c => ({
      time: c.time as any,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
    }));
    candleSeries.setData(chartData);

    // Volume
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

    // Indicators
    const closes = candles.map(c => c.close);
    const times = candles.map(c => c.time);

    if (activeIndicators.has('sma20')) {
      const smaVals = calcSMA(closes, 20);
      const series = chart.addSeries(LineSeries, {
        color: '#26c6da', lineWidth: 1, priceScaleId: 'right',
      });
      const smaData = smaVals.map((v, i) => ({ time: times[i + (closes.length - smaVals.length)] as any, value: v })).filter(d => d.value !== undefined);
      series.setData(smaData);
      indicatorSeriesRef.current.set('sma20', series);
    }

    if (activeIndicators.has('ema12')) {
      const emaVals = calcEMA(closes, 12);
      const series = chart.addSeries(LineSeries, {
        color: '#f59e0b', lineWidth: 1, priceScaleId: 'right',
      });
      const emaData = emaVals.map((v, i) => ({ time: times[i + (closes.length - emaVals.length)] as any, value: v })).filter(d => d.value !== undefined);
      series.setData(emaData);
      indicatorSeriesRef.current.set('ema12', series);
    }

    if (activeIndicators.has('bollinger')) {
      const bb = calcBollingerBands(closes, 20, 2);
      const offset = closes.length - bb.length;
      const upperSeries = chart.addSeries(LineSeries, {
        color: 'rgba(59,130,246,0.5)', lineWidth: 1, priceScaleId: 'right',
      });
      const lowerSeries = chart.addSeries(LineSeries, {
        color: 'rgba(59,130,246,0.5)', lineWidth: 1, priceScaleId: 'right',
      });
      upperSeries.setData(bb.map((b, i) => ({ time: times[i + offset] as any, value: b.upper })));
      lowerSeries.setData(bb.map((b, i) => ({ time: times[i + offset] as any, value: b.lower })));
      indicatorSeriesRef.current.set('bb_upper', upperSeries);
      indicatorSeriesRef.current.set('bb_lower', lowerSeries);
    }

    chart.timeScale().fitContent();

    const handleResize = () => {
      if (chartContainerRef.current) {
        chart.applyOptions({ width: chartContainerRef.current.clientWidth });
      }
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      chart.remove();
      chartApiRef.current = null;
      indicatorSeriesRef.current.clear();
    };
  }, [candles, activeIndicators]);

  // RSI + MACD panels
  const closes = candles.map(c => c.close);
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
      {/* Timeframe strip */}
      <div className="flex items-center justify-between px-3 pt-3 pb-2">
        <div className="flex gap-1">
          {TIMEFRAMES.map(tf => (
            <button
              key={tf}
              onClick={() => onTimeframeChange(tf)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-all ${
                timeframe === tf
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground/60 hover:bg-muted/20'
              }`}
            >
              {tf}
            </button>
          ))}
        </div>
        <button
          onClick={() => setShowIndicatorMenu(!showIndicatorMenu)}
          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10px] font-semibold transition-all ${
            activeIndicators.size > 0 ? 'bg-primary/10 text-primary' : 'text-muted-foreground/50 hover:bg-muted/20'
          }`}
        >
          <BarChart3 className="w-3 h-3" />
          Indicators
          {activeIndicators.size > 0 && (
            <span className="ml-0.5 text-[9px] bg-primary text-primary-foreground rounded-full w-4 h-4 flex items-center justify-center">
              {activeIndicators.size}
            </span>
          )}
        </button>
      </div>

      {/* Indicator toggle pills */}
      {showIndicatorMenu && (
        <div className="flex flex-wrap gap-1.5 px-3 pb-2">
          {INDICATOR_OPTIONS.map(ind => (
            <button
              key={ind.key}
              onClick={() => toggleIndicator(ind.key)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-semibold transition-all border ${
                activeIndicators.has(ind.key)
                  ? 'border-primary/30 bg-primary/10 text-foreground'
                  : 'border-border/20 text-muted-foreground/60 hover:bg-muted/10'
              }`}
            >
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: ind.color }} />
              {ind.label}
            </button>
          ))}
        </div>
      )}

      {/* Chart canvas */}
      <div
        ref={chartContainerRef}
        className="w-full touch-pan-x"
        style={{ height: 280, overscrollBehavior: 'contain' }}
      />

      {/* RSI mini panel */}
      {latestRSI !== null && (
        <div className="px-4 py-2 border-t border-border/10">
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-muted-foreground/50 font-semibold">RSI (14)</span>
            <span className={`text-xs font-mono font-bold ${
              latestRSI > 70 ? 'text-loss' : latestRSI < 30 ? 'text-gain' : 'text-foreground/60'
            }`}>
              {latestRSI.toFixed(1)}
              <span className="text-[9px] ml-1 text-muted-foreground/40">
                {latestRSI > 70 ? 'Overbought' : latestRSI < 30 ? 'Oversold' : 'Neutral'}
              </span>
            </span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-muted/20 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                latestRSI > 70 ? 'bg-loss' : latestRSI < 30 ? 'bg-gain' : 'bg-primary/50'
              }`}
              style={{ width: `${Math.min(100, latestRSI)}%` }}
            />
          </div>
        </div>
      )}

      {/* MACD mini panel */}
      {macdData && macdData.length > 0 && (
        <div className="px-4 py-2 border-t border-border/10">
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-muted-foreground/50 font-semibold">MACD</span>
            <div className="flex items-center gap-3">
              <span className="text-[10px] font-mono">
                <span className="text-muted-foreground/40">Signal: </span>
                <span className="text-foreground/60">{macdData[macdData.length - 1]?.signal?.toFixed(2)}</span>
              </span>
              <span className={`text-xs font-mono font-bold ${
                macdData[macdData.length - 1]?.histogram >= 0 ? 'text-gain' : 'text-loss'
              }`}>
                {macdData[macdData.length - 1]?.histogram?.toFixed(2)}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function StockDetailPage() {
  const { symbol } = useParams<{ symbol: string }>();
  const navigate = useNavigate();
  const [data, setData] = useState<StockFundamentals | null>(null);
  const [loading, setLoading] = useState(true);
  const [sipOpen, setSipOpen] = useState(false);
  const [tradeSheet, setTradeSheet] = useState<{ open: boolean; side: 'buy' | 'sell' }>({ open: false, side: 'buy' });
  const [usdToInr, setUsdToInr] = useState(85.5);
  const [chartTf, setChartTf] = useState('1D');
  const [chartCandles, setChartCandles] = useState<YahooCandle[]>([]);
  const [insightExpanded, setInsightExpanded] = useState(false);
  const { marketRegion } = useTradingStore();
  const aiAnalysis = useStockAIAnalysis(symbol || '', chartTf, marketRegion);
  const { gateWithAd, credits, showLowCreditsPopup, showConfirmPopup, handleConfirm, dismissConfirm, handleWatchAd, dismissPopup, creditCost } = useRewardedAd('AI Insight', 2);

  const fetchData = useCallback(async (tf: string = '1D') => {
    if (!symbol) return;
    if (!data) setLoading(true);

    try {
      const { data: stockRow } = await supabase
        .from('watchlist_stocks')
        .select('symbol, name, yahoo_symbol, stock_type')
        .eq('symbol', symbol)
        .maybeSingle();

      const yahooSym = stockRow?.yahoo_symbol || (symbol.includes('.') || symbol.startsWith('^') ? symbol : `${symbol}.NS`);
      const name = stockRow?.name || symbol;
      const isUS = stockRow?.stock_type === 'US' || (!symbol.endsWith('.NS') && !symbol.endsWith('.BO') && !symbol.startsWith('^') && !stockRow);
      const region: 'IN' | 'US' = isUS ? 'US' : 'IN';

      const [chartData, rate] = await Promise.all([
        fetchYahooFinanceData(symbol, TF_MAP[tf] || '1D', false, region),
        getUsdToInrRate(),
      ]);
      setUsdToInr(rate);

      const isIndian = isIndianSymbol(yahooSym);
      const rawPrice = chartData.regularMarketPrice || 0;
      const price = isIndian ? rawPrice : rawPrice * rate;
      const prevClose = chartData.previousClose || rawPrice;
      const prevCloseFinal = isIndian ? prevClose : prevClose * rate;
      const change = price - prevCloseFinal;
      const changePct = prevCloseFinal > 0 ? (change / prevCloseFinal) * 100 : 0;

      const candles = chartData.candles || [];
      setChartCandles(candles);

      const highs = candles.map(c => c.high);
      const lows = candles.map(c => c.low);
      const volumes = candles.map(c => c.volume);
      const candleHigh = highs.length ? Math.max(...highs) : undefined;
      const candleLow = lows.length ? Math.min(...lows) : undefined;
      const latestVolume = volumes.length ? volumes[volumes.length - 1] : undefined;
      const avgVol = volumes.length ? Math.round(volumes.reduce((s, v) => s + v, 0) / volumes.length) : undefined;

      let fundamentals: Partial<StockFundamentals> = {};
      try {
        const { data: fundData } = await supabase.functions.invoke('yahoo-finance-fundamentals', {
          body: { symbol: yahooSym },
        });
        if (fundData && !fundData.error) {
          fundamentals = {
            marketCap: fundData.marketCap || undefined,
            peRatio: fundData.peRatio || undefined,
            eps: fundData.eps || undefined,
            high52w: fundData.high52w ? (isIndian ? fundData.high52w : fundData.high52w * rate) : undefined,
            low52w: fundData.low52w ? (isIndian ? fundData.low52w : fundData.low52w * rate) : undefined,
            sector: fundData.sector || undefined,
            industry: fundData.industry || undefined,
            volume: fundData.volume || undefined,
            avgVolume: fundData.avgVolume || undefined,
            dividendYield: fundData.dividendYield || undefined,
            beta: fundData.beta || undefined,
          };
        }
      } catch (e) {
        console.warn('Fundamentals API failed', e);
      }

      const high52wFinal = fundamentals.high52w || (candleHigh ? (isIndian ? candleHigh : candleHigh * rate) : undefined);
      const low52wFinal = fundamentals.low52w || (candleLow ? (isIndian ? candleLow : candleLow * rate) : undefined);

      setData({
        name, symbol, yahooSymbol: yahooSym, price, previousClose: prevCloseFinal,
        change, changePercent: changePct, currency: 'INR',
        exchange: chartData.exchangeName || (isIndian ? 'NSE' : 'NASDAQ'),
        candles,
        ...fundamentals,
        high52w: high52wFinal, low52w: low52wFinal,
        volume: fundamentals.volume || latestVolume,
        avgVolume: fundamentals.avgVolume || avgVol,
      });
    } catch (e) {
      console.error('Failed to load stock data', e);
    } finally {
      setLoading(false);
    }
  }, [symbol, data]);

  useEffect(() => { fetchData(chartTf); }, [symbol]);

  const handleTimeframeChange = useCallback((tf: string) => {
    setChartTf(tf);
    fetchData(tf);
  }, [fetchData]);

  if (loading) {
    return (
      <div className="flex flex-col h-[100dvh] bg-background">
        <div className="flex items-center gap-3 px-4 pt-4 pb-3 safe-area-top">
          <button onClick={() => navigate(-1)} className="p-2 -ml-2 rounded-xl hover:bg-muted/30">
            <ArrowLeft className="w-5 h-5 text-foreground" />
          </button>
          <div className="h-5 w-32 bg-muted/30 rounded animate-pulse" />
        </div>
        <div className="flex-1 px-4 space-y-4">
          <div className="h-20 bg-card/40 rounded-2xl animate-pulse" />
          <div className="h-[280px] bg-card/40 rounded-2xl animate-pulse" />
          <div className="grid grid-cols-2 gap-2.5">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="h-16 bg-card/40 rounded-2xl animate-pulse" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex flex-col h-[100dvh] bg-background items-center justify-center">
        <p className="text-sm text-muted-foreground">Stock not found</p>
        <button onClick={() => navigate(-1)} className="mt-4 px-4 py-2 rounded-xl text-sm text-primary hover:bg-muted/20 transition-colors">Go Back</button>
      </div>
    );
  }

  const isUp = data.change >= 0;

  const fundItems: { icon: any; label: string; value: string }[] = [];
  if (data.marketCap) fundItems.push({ icon: Building2, label: 'Market Cap', value: formatLargeNumber(data.marketCap) });
  if (data.peRatio) fundItems.push({ icon: BarChart3, label: 'P/E Ratio', value: data.peRatio.toFixed(2) });
  if (data.eps) fundItems.push({ icon: DollarSign, label: 'EPS', value: `₹${data.eps.toFixed(2)}` });
  if (data.volume) fundItems.push({ icon: Activity, label: 'Volume', value: data.volume.toLocaleString('en-IN') });
  if (data.avgVolume) fundItems.push({ icon: Layers, label: 'Avg Volume', value: data.avgVolume.toLocaleString('en-IN') });
  if (data.high52w) fundItems.push({ icon: TrendingUp, label: '52W High', value: `₹${data.high52w.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` });
  if (data.low52w) fundItems.push({ icon: TrendingDown, label: '52W Low', value: `₹${data.low52w.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` });
  if (data.dividendYield && data.dividendYield > 0) fundItems.push({ icon: Target, label: 'Div Yield', value: `${(data.dividendYield * 100).toFixed(2)}%` });
  if (data.beta) fundItems.push({ icon: Activity, label: 'Beta', value: data.beta.toFixed(2) });

  return (
    <div className="flex flex-col h-[100dvh] bg-background">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 pt-4 pb-2 safe-area-top">
        <button onClick={() => navigate(-1)} className="p-2 -ml-2 rounded-xl hover:bg-muted/30 active:scale-95 transition-transform">
          <ArrowLeft className="w-5 h-5 text-foreground" />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-base font-bold text-foreground truncate">{data.name}</h1>
          <p className="text-[10px] text-muted-foreground/50 font-mono">{data.symbol} · {data.exchange}</p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto pb-28">
        {/* Price Hero */}
        <div className="px-5 pt-3 pb-4">
          <div className="flex items-baseline gap-3">
            <span className="font-mono text-[32px] font-bold tracking-tight text-foreground">
              ₹{data.price.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          <div className="flex items-center gap-2 mt-1">
            <span className={`flex items-center gap-0.5 text-sm font-mono font-semibold ${isUp ? 'text-gain' : 'text-loss'}`}>
              {isUp ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
              {isUp ? '+' : ''}₹{Math.abs(data.change).toFixed(2)}
            </span>
            <span className={`text-xs font-mono font-semibold px-2 py-0.5 rounded-full ${
              isUp ? 'bg-gain/10 text-gain' : 'bg-loss/10 text-loss'
            }`}>
              {isUp ? '+' : ''}{data.changePercent.toFixed(2)}%
            </span>
          </div>
        </div>

        {/* Candlestick Chart with Indicators */}
        <StockChart
          candles={chartCandles}
          timeframe={chartTf}
          onTimeframeChange={handleTimeframeChange}
        />

        {/* 52-Week Range Bar */}
        {data.high52w != null && data.low52w != null && (
          <div className="px-4 pb-4">
            <div className="rounded-2xl bg-card/40 p-4 space-y-2.5">
              <p className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">52-Week Range</p>
              <div className="space-y-1.5">
                <div className="flex justify-between text-[10px] font-mono text-muted-foreground/60">
                  <span>₹{data.low52w.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
                  <span>₹{data.high52w.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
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

        {/* Company Fundamentals */}
        <div className="px-4 pb-5">
          <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider mb-3 px-1">Fundamentals</p>
          {fundItems.length > 0 ? (
            <div className="grid grid-cols-2 gap-2.5">
              {fundItems.map((item) => (
                <FundCard key={item.label} icon={item.icon} label={item.label} value={item.value} />
              ))}
            </div>
          ) : (
            <div className="rounded-2xl bg-card/40 p-6 text-center">
              <p className="text-xs text-muted-foreground/50">Fundamental data unavailable for this stock</p>
            </div>
          )}
        </div>

        {/* AI Insight Section */}
        <div className="px-4 pb-5">
          <div className="flex items-center justify-between mb-3 px-1">
            <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider">AI Insight</p>
            <button
              onClick={() => gateWithAd(aiAnalysis.refresh)}
              disabled={aiAnalysis.loading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/10 border border-primary/20 hover:bg-primary/20 transition-colors text-primary text-[10px] font-semibold active:scale-[0.97] disabled:opacity-50"
              style={{ minHeight: 32 }}
            >
              {aiAnalysis.loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {aiAnalysis.loading ? 'Analyzing...' : 'Generate Insight'}
              <span className="text-[9px] text-primary/60 ml-0.5">· 2 credits</span>
            </button>
          </div>

          {aiAnalysis.result ? (
            <div className="rounded-2xl bg-card/40 border border-border/20 overflow-hidden">
              {/* Insight Header */}
              <button
                onClick={() => setInsightExpanded(!insightExpanded)}
                className="w-full flex items-center justify-between px-4 py-3.5"
              >
                <div className="flex items-center gap-2.5">
                  <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                    aiAnalysis.result.signal === 'buy' ? 'bg-gain/10' :
                    aiAnalysis.result.signal === 'sell' ? 'bg-loss/10' : 'bg-warning/10'
                  }`}>
                    <Sparkles className={`w-4 h-4 ${
                      aiAnalysis.result.signal === 'buy' ? 'text-gain' :
                      aiAnalysis.result.signal === 'sell' ? 'text-loss' : 'text-warning'
                    }`} />
                  </div>
                  <div className="text-left">
                    <p className="text-xs font-bold text-foreground">
                      {aiAnalysis.result.detailedSignal}
                    </p>
                    <p className={`text-[10px] font-semibold ${
                      aiAnalysis.result.signal === 'buy' ? 'text-gain' :
                      aiAnalysis.result.signal === 'sell' ? 'text-loss' : 'text-warning'
                    }`}>
                      {aiAnalysis.result.predictedMove.toUpperCase()} · {aiAnalysis.result.riskLevel.toUpperCase()} RISK
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`text-xs font-mono font-bold px-2 py-1 rounded-lg ${
                    aiAnalysis.result.confidence >= 70 ? 'bg-gain/10 text-gain' :
                    aiAnalysis.result.confidence >= 40 ? 'bg-warning/10 text-warning' : 'bg-loss/10 text-loss'
                  }`}>
                    {aiAnalysis.result.confidence}%
                  </span>
                  <ChevronUp className={`w-4 h-4 text-muted-foreground/40 transition-transform ${insightExpanded ? '' : 'rotate-180'}`} />
                </div>
              </button>

              {/* Expanded detail */}
              {insightExpanded && (
                <div className="px-4 pb-4 space-y-3 border-t border-border/10 pt-3 animate-in fade-in slide-in-from-top-2 duration-200">
                  {/* Confidence Gauge (Speedometer) */}
                  <div className="flex justify-center">
                    <ConfidenceGauge value={aiAnalysis.result.confidence / 100} label="AI Confidence" size={120} />
                  </div>

                  <p className="text-[11px] text-muted-foreground/70 leading-relaxed">{aiAnalysis.result.reasoning}</p>

                  {/* Technical Indicators Grid */}
                  {aiAnalysis.result.indicators && (
                    <div className="space-y-1.5">
                      <p className="text-[10px] text-muted-foreground/40 uppercase tracking-wider font-semibold">Technical Indicators</p>
                      <div className="grid grid-cols-3 gap-1.5">
                        <div className="rounded-xl bg-muted/10 p-2 text-center">
                          <p className="text-[8px] text-muted-foreground/40 uppercase">RSI</p>
                          <p className={`text-[11px] font-bold font-mono mt-0.5 ${
                            aiAnalysis.result.indicators.rsi > 70 ? 'text-loss' :
                            aiAnalysis.result.indicators.rsi < 30 ? 'text-gain' : 'text-foreground/80'
                          }`}>{aiAnalysis.result.indicators.rsi.toFixed(1)}</p>
                        </div>
                        <div className="rounded-xl bg-muted/10 p-2 text-center">
                          <p className="text-[8px] text-muted-foreground/40 uppercase">MACD</p>
                          <p className={`text-[11px] font-bold font-mono mt-0.5 ${
                            aiAnalysis.result.indicators.macd >= 0 ? 'text-gain' : 'text-loss'
                          }`}>{aiAnalysis.result.indicators.macd.toFixed(2)}</p>
                        </div>
                        <div className="rounded-xl bg-muted/10 p-2 text-center">
                          <p className="text-[8px] text-muted-foreground/40 uppercase">ADX</p>
                          <p className="text-[11px] font-bold font-mono mt-0.5 text-foreground/80">{aiAnalysis.result.indicators.adx.toFixed(1)}</p>
                        </div>
                        <div className="rounded-xl bg-muted/10 p-2 text-center">
                          <p className="text-[8px] text-muted-foreground/40 uppercase">SMA 20</p>
                          <p className="text-[11px] font-bold font-mono mt-0.5 text-foreground/80">{aiAnalysis.result.indicators.sma20.toFixed(1)}</p>
                        </div>
                        <div className="rounded-xl bg-muted/10 p-2 text-center">
                          <p className="text-[8px] text-muted-foreground/40 uppercase">SMA 50</p>
                          <p className="text-[11px] font-bold font-mono mt-0.5 text-foreground/80">{aiAnalysis.result.indicators.sma50.toFixed(1)}</p>
                        </div>
                        <div className="rounded-xl bg-muted/10 p-2 text-center">
                          <p className="text-[8px] text-muted-foreground/40 uppercase">ATR</p>
                          <p className="text-[11px] font-bold font-mono mt-0.5 text-foreground/80">{aiAnalysis.result.indicators.atr.toFixed(2)}</p>
                        </div>
                        <div className="rounded-xl bg-muted/10 p-2 text-center">
                          <p className="text-[8px] text-muted-foreground/40 uppercase">BB Upper</p>
                          <p className="text-[11px] font-bold font-mono mt-0.5 text-foreground/80">{aiAnalysis.result.indicators.bbUpper.toFixed(1)}</p>
                        </div>
                        <div className="rounded-xl bg-muted/10 p-2 text-center">
                          <p className="text-[8px] text-muted-foreground/40 uppercase">BB Lower</p>
                          <p className="text-[11px] font-bold font-mono mt-0.5 text-foreground/80">{aiAnalysis.result.indicators.bbLower.toFixed(1)}</p>
                        </div>
                        <div className="rounded-xl bg-muted/10 p-2 text-center">
                          <p className="text-[8px] text-muted-foreground/40 uppercase">VWAP</p>
                          <p className="text-[11px] font-bold font-mono mt-0.5 text-foreground/80">{aiAnalysis.result.indicators.vwap.toFixed(1)}</p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Market Regime */}
                  {aiAnalysis.result.regime && (
                    <div className="flex items-center gap-2 px-1">
                      <span className="text-[9px] text-muted-foreground/40 uppercase">Regime:</span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                        aiAnalysis.result.regime.regime === 'trending_up' ? 'bg-gain/10 text-gain' :
                        aiAnalysis.result.regime.regime === 'trending_down' ? 'bg-loss/10 text-loss' : 'bg-warning/10 text-warning'
                      }`}>{aiAnalysis.result.regime.regime.replace('_', ' ').toUpperCase()}</span>
                      <span className="text-[9px] text-muted-foreground/40">· Vol: {aiAnalysis.result.regime.volatilityLevel}</span>
                    </div>
                  )}

                  {aiAnalysis.result.keyFactors.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[10px] text-muted-foreground/40 uppercase tracking-wider font-semibold">Key Factors</p>
                      <div className="flex flex-wrap gap-1.5">
                        {aiAnalysis.result.keyFactors.map((f, i) => (
                          <span key={i} className="text-[10px] px-2 py-1 rounded-lg bg-muted/20 text-muted-foreground/60">{f}</span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Risk Metrics */}
                  {aiAnalysis.result.riskMetrics && (
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-xl bg-muted/10 p-2.5 text-center">
                        <p className="text-[9px] text-muted-foreground/40 uppercase">Stop Loss</p>
                        <p className="text-[11px] font-bold text-loss font-mono mt-0.5">₹{aiAnalysis.result.riskMetrics.suggestedStopLoss.toFixed(1)}</p>
                      </div>
                      <div className="rounded-xl bg-muted/10 p-2.5 text-center">
                        <p className="text-[9px] text-muted-foreground/40 uppercase">Take Profit</p>
                        <p className="text-[11px] font-bold text-gain font-mono mt-0.5">₹{aiAnalysis.result.riskMetrics.suggestedTakeProfit.toFixed(1)}</p>
                      </div>
                      <div className="rounded-xl bg-muted/10 p-2.5 text-center">
                        <p className="text-[9px] text-muted-foreground/40 uppercase">Position Size</p>
                        <p className="text-[11px] font-bold text-foreground/80 font-mono mt-0.5">{aiAnalysis.result.riskMetrics.positionSizePct.toFixed(1)}%</p>
                      </div>
                      <div className="rounded-xl bg-muted/10 p-2.5 text-center">
                        <p className="text-[9px] text-muted-foreground/40 uppercase">Risk:Reward</p>
                        <p className="text-[11px] font-bold text-foreground/80 font-mono mt-0.5">1:{aiAnalysis.result.riskMetrics.riskRewardRatio.toFixed(1)}</p>
                      </div>
                    </div>
                  )}

                  {/* Target / Stop from AI */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-xl bg-muted/10 p-2.5 text-center">
                      <p className="text-[9px] text-muted-foreground/40 uppercase">Risk Level</p>
                      <p className={`text-[11px] font-bold mt-0.5 ${
                        aiAnalysis.result.riskLevel === 'low' ? 'text-gain' :
                        aiAnalysis.result.riskLevel === 'medium' ? 'text-warning' : 'text-loss'
                      }`}>{aiAnalysis.result.riskLevel.toUpperCase()}</p>
                    </div>
                    {aiAnalysis.result.targetPrice && (
                      <div className="rounded-xl bg-muted/10 p-2.5 text-center">
                        <p className="text-[9px] text-muted-foreground/40 uppercase">AI Target</p>
                        <p className="text-[11px] font-bold text-foreground/80 font-mono mt-0.5">₹{aiAnalysis.result.targetPrice.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</p>
                      </div>
                    )}
                    {aiAnalysis.result.stopLoss && (
                      <div className="rounded-xl bg-muted/10 p-2.5 text-center">
                        <p className="text-[9px] text-muted-foreground/40 uppercase">AI Stop</p>
                        <p className="text-[11px] font-bold text-loss font-mono mt-0.5">₹{aiAnalysis.result.stopLoss.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</p>
                      </div>
                    )}
                  </div>

                  <p className="text-[8px] text-center text-muted-foreground/25">AI Insight · Observational only · Not financial advice</p>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl bg-card/40 border border-border/20 p-4 text-center">
              <p className="text-[11px] text-muted-foreground/40">Tap "Generate Insight" to analyze {symbol}</p>
            </div>
          )}
          {aiAnalysis.error && (
            <p className="text-[10px] text-loss/60 mt-2 text-center">{aiAnalysis.error}</p>
          )}
        </div>
      </div>

      {/* Sticky Bottom Actions */}
      <div className="fixed bottom-0 left-0 right-0 z-[100] bg-background/80 backdrop-blur-xl border-t border-border/20 safe-area-bottom">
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

      <TradeBottomSheet
        open={tradeSheet.open}
        onClose={() => setTradeSheet({ ...tradeSheet, open: false })}
        side={tradeSheet.side}
        symbol={data.symbol}
        price={data.price}
        stockName={data.name}
      />

      <SipCreateModal
        open={sipOpen}
        onClose={() => setSipOpen(false)}
        defaultAssetType="stock"
        defaultSymbol={data.symbol}
      />

      <CreditConfirmPopup
        open={showConfirmPopup}
        onClose={dismissConfirm}
        onConfirm={handleConfirm}
        credits={credits}
        cost={creditCost}
        featureName="AI Analysis"
      />
      <LowCreditsPopup
        open={showLowCreditsPopup}
        onClose={dismissPopup}
        onWatchAd={handleWatchAd}
        credits={credits}
        needed={creditCost}
      />
    </div>
  );
}

function FundCard({ icon: Icon, label, value }: { icon: any; label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-card/40 p-3.5 space-y-1.5">
      <div className="flex items-center gap-1.5">
        <Icon className="w-3 h-3 text-muted-foreground/40" />
        <p className="text-[9px] text-muted-foreground/50 uppercase tracking-wider font-semibold">{label}</p>
      </div>
      <p className="font-mono text-sm font-bold text-foreground">{value}</p>
    </div>
  );
}

import { useEffect, useState, useCallback, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, TrendingUp, TrendingDown, BarChart3, DollarSign, Activity, Building2, Target, ArrowUpRight, ArrowDownRight, CandlestickChart, Layers } from 'lucide-react';
import { useTradingStore } from '@/stores/tradingStore';
import { Button } from '@/components/ui/button';
import { fetchYahooFinanceData, YahooCandle } from '@/lib/yahooFinance';
import { supabase } from '@/integrations/supabase/client';
import { getUsdToInrRate } from '@/lib/exchangeRate';
import SipCreateModal from '@/components/SipCreateModal';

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

const INDIAN_INDICES = ['^NSEI', '^BSESN', '^NSEBANK'];
const isIndianSymbol = (y?: string) => !!y && (y.endsWith('.NS') || y.endsWith('.BO') || INDIAN_INDICES.includes(y));

function formatLargeNumber(n: number) {
  if (n >= 1e12) return `₹${(n / 1e12).toFixed(2)}T`;
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)}Cr`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(2)}L`;
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

/* ─── Mini sparkline chart ─── */
function MiniChart({ candles, isUp }: { candles: YahooCandle[]; isUp: boolean }) {
  const points = useMemo(() => {
    if (!candles.length) return '';
    const closes = candles.map(c => c.close);
    const min = Math.min(...closes);
    const max = Math.max(...closes);
    const range = max - min || 1;
    const w = 360;
    const h = 140;
    const pad = 8;

    return closes.map((c, i) => {
      const x = pad + (i / (closes.length - 1)) * (w - pad * 2);
      const y = pad + (1 - (c - min) / range) * (h - pad * 2);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
  }, [candles]);

  const areaPath = useMemo(() => {
    if (!points) return '';
    return `${points} L360,140 L8,140 Z`;
  }, [points]);

  if (!candles.length) return null;

  const color = isUp ? 'hsl(var(--gain))' : 'hsl(var(--loss))';
  const gradId = isUp ? 'grad-up' : 'grad-down';

  return (
    <div className="mx-4 mb-4 rounded-2xl bg-card/40 overflow-hidden">
      <div className="flex items-center justify-between px-4 pt-3 pb-1">
        <span className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">6M Price Chart</span>
        <button
          onClick={() => {}}
          className="text-[10px] text-primary font-semibold"
        >
          Full Chart →
        </button>
      </div>
      <svg viewBox="0 0 360 140" className="w-full h-[140px]" preserveAspectRatio="none">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.25" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill={`url(#${gradId})`} />
        <path d={points} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

export default function StockDetailPage() {
  const { symbol } = useParams<{ symbol: string }>();
  const navigate = useNavigate();
  const [data, setData] = useState<StockFundamentals | null>(null);
  const [loading, setLoading] = useState(true);
  const [sipOpen, setSipOpen] = useState(false);
  const [usdToInr, setUsdToInr] = useState(85.5);
  const [chartTf, setChartTf] = useState<'1D' | '1W'>('1D');

  const fetchFundamentals = useCallback(async () => {
    if (!symbol) return;
    setLoading(true);

    try {
      const { data: stockRow } = await supabase
        .from('watchlist_stocks')
        .select('symbol, name, yahoo_symbol, stock_type')
        .eq('symbol', symbol)
        .maybeSingle();

      const yahooSym = stockRow?.yahoo_symbol || (symbol.includes('.') || symbol.startsWith('^') ? symbol : `${symbol}.NS`);
      const name = stockRow?.name || symbol;

      const [chartData, rate] = await Promise.all([
        fetchYahooFinanceData(symbol, '1D'),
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

      // Compute 52w high/low from candle data as reliable fallback
      const candles = chartData.candles || [];
      const highs = candles.map(c => c.high);
      const lows = candles.map(c => c.low);
      const volumes = candles.map(c => c.volume);
      const candleHigh = highs.length ? Math.max(...highs) : undefined;
      const candleLow = lows.length ? Math.min(...lows) : undefined;
      const latestVolume = volumes.length ? volumes[volumes.length - 1] : undefined;
      const avgVol = volumes.length ? Math.round(volumes.reduce((s, v) => s + v, 0) / volumes.length) : undefined;

      // Try API fundamentals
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
        console.warn('Fundamentals API failed, using candle fallbacks', e);
      }

      // Apply candle-based fallbacks
      const high52wFinal = fundamentals.high52w || (candleHigh ? (isIndian ? candleHigh : candleHigh * rate) : undefined);
      const low52wFinal = fundamentals.low52w || (candleLow ? (isIndian ? candleLow : candleLow * rate) : undefined);

      setData({
        name,
        symbol,
        yahooSymbol: yahooSym,
        price,
        previousClose: prevCloseFinal,
        change,
        changePercent: changePct,
        currency: 'INR',
        exchange: chartData.exchangeName || (isIndian ? 'NSE' : 'NASDAQ'),
        candles,
        high52w: high52wFinal,
        low52w: low52wFinal,
        volume: fundamentals.volume || latestVolume,
        avgVolume: fundamentals.avgVolume || avgVol,
        ...fundamentals,
        // Re-override the fallback fields
        ...(high52wFinal ? { high52w: high52wFinal } : {}),
        ...(low52wFinal ? { low52w: low52wFinal } : {}),
        ...(latestVolume && !fundamentals.volume ? { volume: latestVolume } : {}),
        ...(avgVol && !fundamentals.avgVolume ? { avgVolume: avgVol } : {}),
      });
    } catch (e) {
      console.error('Failed to load stock data', e);
    } finally {
      setLoading(false);
    }
  }, [symbol]);

  useEffect(() => {
    fetchFundamentals();
  }, [fetchFundamentals]);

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
          <div className="h-[140px] bg-card/40 rounded-2xl animate-pulse" />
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
        <Button variant="ghost" onClick={() => navigate(-1)} className="mt-4">Go Back</Button>
      </div>
    );
  }

  const isUp = data.change >= 0;

  // Build fundamentals list for clean rendering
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

      <div className="flex-1 overflow-y-auto pb-36">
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

        {/* Mini Chart */}
        <MiniChart candles={data.candles} isUp={isUp} />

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
                    style={{
                      width: `${Math.min(100, Math.max(0, ((data.price - data.low52w) / (data.high52w - data.low52w)) * 100))}%`,
                    }}
                  />
                  <div
                    className="absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-foreground border-2 border-background shadow-md"
                    style={{
                      left: `${Math.min(97, Math.max(3, ((data.price - data.low52w) / (data.high52w - data.low52w)) * 100))}%`,
                    }}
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
      </div>

      {/* Sticky Bottom Actions */}
      <div className="fixed bottom-0 left-0 right-0 z-[100] bg-background/80 backdrop-blur-xl border-t border-border/30 safe-area-bottom">
        <div className="flex gap-3 p-4 max-w-md mx-auto">
          <Button
            onClick={() => setSipOpen(true)}
            className="flex-1 h-12 rounded-xl text-sm font-bold gap-2"
          >
            <TrendingUp className="w-4 h-4" />
            Start SIP
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              useTradingStore.getState().setSelectedSymbol(data.symbol);
              navigate('/');
            }}
            className="flex-1 h-12 rounded-xl text-sm font-bold gap-2 border-border/30"
          >
            <CandlestickChart className="w-4 h-4" />
            View Chart
          </Button>
        </div>
      </div>

      <SipCreateModal
        open={sipOpen}
        onClose={() => setSipOpen(false)}
        defaultAssetType="stock"
        defaultSymbol={data.symbol}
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

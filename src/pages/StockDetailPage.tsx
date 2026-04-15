import { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, TrendingUp, TrendingDown, BarChart3, DollarSign, Activity, Building2, Target, ArrowUpRight, ArrowDownRight, CandlestickChart } from 'lucide-react';
import { useTradingStore } from '@/stores/tradingStore';
import { Button } from '@/components/ui/button';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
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
  // Fundamentals (from Yahoo v10 / v6 modules)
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

export default function StockDetailPage() {
  const { symbol } = useParams<{ symbol: string }>();
  const navigate = useNavigate();
  const [data, setData] = useState<StockFundamentals | null>(null);
  const [loading, setLoading] = useState(true);
  const [sipOpen, setSipOpen] = useState(false);
  const [usdToInr, setUsdToInr] = useState(85.5);

  const fetchFundamentals = useCallback(async () => {
    if (!symbol) return;
    setLoading(true);

    try {
      // Look up stock in watchlist_stocks to get yahoo_symbol
      const { data: stockRow } = await supabase
        .from('watchlist_stocks')
        .select('symbol, name, yahoo_symbol, stock_type')
        .eq('symbol', symbol)
        .maybeSingle();

      const yahooSym = stockRow?.yahoo_symbol || (symbol.includes('.') || symbol.startsWith('^') ? symbol : `${symbol}.NS`);
      const name = stockRow?.name || symbol;

      // Fetch chart data for price
      const chartData = await fetchYahooFinanceData(symbol, '1D');
      const rate = await getUsdToInrRate();
      setUsdToInr(rate);

      const isIndian = isIndianSymbol(yahooSym);
      const rawPrice = chartData.regularMarketPrice || 0;
      const price = isIndian ? rawPrice : rawPrice * rate;
      const prevClose = chartData.previousClose || rawPrice;
      const prevCloseFinal = isIndian ? prevClose : prevClose * rate;
      const change = price - prevCloseFinal;
      const changePct = prevCloseFinal > 0 ? (change / prevCloseFinal) * 100 : 0;

      // Fetch fundamentals via Yahoo quoteSummary
      let fundamentals: Partial<StockFundamentals> = {};
      try {
        const { data: fundData } = await supabase.functions.invoke('yahoo-finance-fundamentals', {
          body: { symbol: yahooSym },
        });
        if (fundData && !fundData.error) {
          fundamentals = {
            marketCap: fundData.marketCap,
            peRatio: fundData.peRatio,
            eps: fundData.eps,
            high52w: fundData.high52w ? (isIndian ? fundData.high52w : fundData.high52w * rate) : undefined,
            low52w: fundData.low52w ? (isIndian ? fundData.low52w : fundData.low52w * rate) : undefined,
            sector: fundData.sector,
            industry: fundData.industry,
            volume: fundData.volume,
            avgVolume: fundData.avgVolume,
            dividendYield: fundData.dividendYield,
            beta: fundData.beta,
          };
        }
      } catch (e) {
        console.warn('Fundamentals fetch failed, using basic data', e);
      }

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
        ...fundamentals,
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
          <div className="h-48 bg-card/40 rounded-2xl animate-pulse" />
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
        <div className="px-5 pt-3 pb-5">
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

        {/* Quick Stats */}
        <div className="px-4 pb-5">
          <div className="grid grid-cols-2 gap-2.5">
            {data.marketCap !== undefined && (
              <FundCard icon={Building2} label="Market Cap" value={formatLargeNumber(data.marketCap)} />
            )}
            {data.peRatio !== undefined && (
              <FundCard icon={BarChart3} label="P/E Ratio" value={data.peRatio.toFixed(2)} />
            )}
            {data.eps !== undefined && (
              <FundCard icon={DollarSign} label="EPS" value={`₹${data.eps.toFixed(2)}`} />
            )}
            {data.volume !== undefined && (
              <FundCard icon={Activity} label="Volume" value={data.volume.toLocaleString('en-IN')} />
            )}
            {data.high52w !== undefined && (
              <FundCard icon={TrendingUp} label="52W High" value={`₹${data.high52w.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`} />
            )}
            {data.low52w !== undefined && (
              <FundCard icon={TrendingDown} label="52W Low" value={`₹${data.low52w.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`} />
            )}
            {data.dividendYield !== undefined && data.dividendYield > 0 && (
              <FundCard icon={Target} label="Div Yield" value={`${(data.dividendYield * 100).toFixed(2)}%`} />
            )}
            {data.beta !== undefined && (
              <FundCard icon={Activity} label="Beta" value={data.beta.toFixed(2)} />
            )}
          </div>
        </div>

        {/* Sector / Industry */}
        {(data.sector || data.industry) && (
          <div className="px-4 pb-5">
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

        {/* 52-Week Range Bar */}
        {data.high52w !== undefined && data.low52w !== undefined && (
          <div className="px-4 pb-5">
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
              navigate('/');
              // Set the symbol for trading after navigating
              setTimeout(() => {
                const { setSelectedSymbol } = require('@/stores/tradingStore').useTradingStore.getState();
                setSelectedSymbol(data.symbol);
              }, 100);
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

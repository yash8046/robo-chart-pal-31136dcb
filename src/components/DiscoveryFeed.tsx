import { useTradingStore } from '@/stores/tradingStore';
import { useShallow } from 'zustand/react/shallow';
import { bumpCounter } from '@/lib/trackCounter';
import { useNavigate } from 'react-router-dom';
import { TrendingUp, TrendingDown, Activity, BarChart3, Zap, BookOpen, Star, ChevronRight, ArrowUpRight, ArrowDownRight } from 'lucide-react';
import StockLogo from '@/components/StockLogo';
import AnimatedNumber from '@/components/AnimatedNumber';
import { formatPrice as formatPriceCentral } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';

interface MarketStock {
  symbol: string;
  name: string;
  price: number;
  change: number;
}

/* ─── Horizontal Card Strip ─── */
function HorizontalSection({
  title,
  subtitle,
  icon: Icon,
  iconColor,
  badge,
  items,
  onViewAll,
  sourceCurrency = 'INR',
}: {
  title: string;
  subtitle: string;
  icon: any;
  iconColor: string;
  badge?: string;
  items: { symbol: string; name: string; price: number; change: number }[];
  onViewAll?: () => void;
  /** Currency the incoming prices are quoted in — display follows the account region. */
  sourceCurrency?: 'INR' | 'USD';
}) {
  const navigate = useNavigate();
  useActiveCurrency();
  if (items.length === 0) return null;

  return (
    <div>
      <div className="flex items-center justify-between px-1 mb-2.5">
        <div className="flex items-center gap-2">
          <div className={`p-1.5 rounded-lg ${iconColor}`}>
            <Icon className="w-3.5 h-3.5" />
          </div>
          <div>
            <span className="text-[13px] font-semibold text-foreground/90">{title}</span>
            <p className="text-[9px] text-muted-foreground/40 leading-tight">{subtitle}</p>
          </div>
        </div>
        {badge && <span className="text-[8px] text-muted-foreground/30 font-mono uppercase">{badge}</span>}
      </div>
      <div className="flex gap-2.5 overflow-x-auto scrollbar-thin pb-1 -mx-1 px-1">
        {items.map(s => (
          <button
            key={s.symbol}
            onClick={() => { bumpCounter('mover_taps'); navigate(`/stock/${s.symbol}`); }}
            className="flex-shrink-0 glass-surface rounded-2xl p-3 min-w-[130px] max-w-[150px] text-left card-interactive hover:bg-card/50 space-y-1.5"
          >
            <div className="flex items-center gap-2">
              <StockLogo symbol={s.symbol} name={s.name} size="sm" />
              <div className="min-w-0">
                <p className="font-mono text-[11px] font-bold text-foreground/90 truncate">{s.symbol}</p>
                <p className="text-[8px] text-muted-foreground/30 truncate">{s.name}</p>
              </div>
            </div>
            <div className="flex items-center justify-between">
              <AnimatedNumber
                value={s.price}
                format={v => formatPriceCentral(v, sourceCurrency, { decimals: 1 })}
                className="font-mono text-[12px] font-bold text-foreground"
              />
              <span className={`flex items-center gap-0.5 text-[10px] font-mono font-semibold ${s.change >= 0 ? 'text-gain' : 'text-loss'}`}>
                {s.change >= 0 ? <ArrowUpRight className="w-2.5 h-2.5" /> : <ArrowDownRight className="w-2.5 h-2.5" />}
                {s.change >= 0 ? '+' : ''}{s.change.toFixed(2)}%
              </span>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ─── Learning Cards ─── */
const LEARNING_TOPICS = [
  { title: 'What is RSI?', desc: 'Relative Strength Index measures momentum', icon: Activity },
  { title: 'EMA Explained', desc: 'Exponential Moving Average for trends', icon: TrendingUp },
  { title: 'Volume Analysis', desc: 'Why trading volume matters', icon: BarChart3 },
  { title: 'MACD Basics', desc: 'Moving Average Convergence Divergence', icon: Zap },
];

function LearnSection() {
  return (
    <div>
      <div className="flex items-center gap-2 px-1 mb-2.5">
        <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
          <BookOpen className="w-3.5 h-3.5" />
        </div>
        <div>
          <span className="text-[13px] font-semibold text-foreground/90">Learn & Explore</span>
          <p className="text-[9px] text-muted-foreground/40">Build your trading knowledge</p>
        </div>
      </div>
      <div className="flex gap-2.5 overflow-x-auto scrollbar-thin pb-1 -mx-1 px-1">
        {LEARNING_TOPICS.map(t => (
          <div key={t.title} className="flex-shrink-0 glass-surface rounded-2xl p-3 min-w-[140px] max-w-[160px] space-y-2 card-interactive">
            <div className="p-2 rounded-xl bg-primary/8 w-fit">
              <t.icon className="w-4 h-4 text-primary/70" />
            </div>
            <p className="text-[11px] font-semibold text-foreground/85">{t.title}</p>
            <p className="text-[9px] text-muted-foreground/40 leading-snug">{t.desc}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ─── Main Discovery Feed ─── */
interface DiscoveryFeedProps {
  gainers: MarketStock[];
  losers: MarketStock[];
  loading: boolean;
}

export default function DiscoveryFeed({ gainers, losers, loading }: DiscoveryFeedProps) {
  const { watchlist, marketRegion } = useTradingStore(useShallow((s) => ({ watchlist: s.watchlist, marketRegion: s.marketRegion })));
  // Movers are quoted in their own market's currency; display converts to the
  // account's active currency (region setting).
  const sourceCurrency: 'INR' | 'USD' = marketRegion === 'IN' ? 'INR' : 'USD';
  const exchangeLabel = marketRegion === 'IN' ? 'NSE' : 'US';

  // Derive sections from available data
  const allMovers = [...gainers, ...losers];
  
  // "Most Traded" - highest absolute change (proxy for volume activity)
  const mostTraded = [...allMovers]
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
    .slice(0, 8);

  // "Unusual Volume Activity" - stocks with change > 3%
  const volumeSpikes = allMovers
    .filter(s => Math.abs(s.change) > 3)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
    .slice(0, 6);

  // "High Volatility" - largest swings
  const highVolatility = allMovers
    .filter(s => Math.abs(s.change) > 2)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
    .slice(0, 6);

  // Watchlist insights
  const withPrices = watchlist.filter(w => w.price > 0);
  const watchlistGainers = [...withPrices].sort((a, b) => b.changePercent - a.changePercent).filter(s => s.changePercent > 0).slice(0, 5)
    .map(s => ({ symbol: s.symbol, name: s.name, price: s.price, change: s.changePercent }));
  const watchlistLosers = [...withPrices].sort((a, b) => a.changePercent - b.changePercent).filter(s => s.changePercent < 0).slice(0, 5)
    .map(s => ({ symbol: s.symbol, name: s.name, price: s.price, change: s.changePercent }));

  const SkeletonStrip = () => (
    <div className="flex gap-2.5 overflow-x-auto pb-1 -mx-1 px-1">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="flex-shrink-0 glass-surface rounded-2xl p-3 min-w-[130px] animate-pulse space-y-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-muted-foreground/10" />
            <div className="space-y-1">
              <div className="h-3 w-12 bg-muted-foreground/10 rounded" />
              <div className="h-2 w-16 bg-muted-foreground/10 rounded" />
            </div>
          </div>
          <div className="h-3 w-14 bg-muted-foreground/10 rounded" />
        </div>
      ))}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Top Gainers */}
      {loading ? (
        <div>
          <div className="flex items-center gap-2 px-1 mb-2.5">
            <div className="p-1.5 rounded-lg bg-gain/10 text-gain"><TrendingUp className="w-3.5 h-3.5" /></div>
            <div>
              <span className="text-[13px] font-semibold text-foreground/90">Top Gainers</span>
              <p className="text-[9px] text-muted-foreground/40">Loading market data…</p>
            </div>
          </div>
          <SkeletonStrip />
        </div>
      ) : (
        <HorizontalSection
          title="Top Gainers"
          subtitle="Stocks with highest price increase"
          icon={TrendingUp}
          iconColor="bg-gain/10 text-gain"
          badge={`Live · ${exchangeLabel}`}
          items={gainers.slice(0, 8)}
          sourceCurrency={sourceCurrency}
        />
      )}

      {/* Top Losers */}
      {!loading && losers.length > 0 && (
        <HorizontalSection
          title="Top Losers"
          subtitle="Stocks with largest price decline"
          icon={TrendingDown}
          iconColor="bg-loss/10 text-loss"
          badge={`Live · ${exchangeLabel}`}
          items={losers.slice(0, 8)}
          sourceCurrency={sourceCurrency}
        />
      )}

      {/* Most Traded */}
      {!loading && mostTraded.length > 0 && (
        <HorizontalSection
          title="Most Active"
          subtitle="Stocks with highest price movement today"
          icon={BarChart3}
          iconColor="bg-primary/10 text-primary"
          badge="Based on activity"
          items={mostTraded}
          sourceCurrency={sourceCurrency}
        />
      )}

      {/* Volume Spikes */}
      {!loading && volumeSpikes.length > 0 && (
        <HorizontalSection
          title="Unusual Activity"
          subtitle="Stocks with significant price changes"
          icon={Zap}
          iconColor="bg-warning/10 text-warning"
          badge="Price movement"
          items={volumeSpikes}
          sourceCurrency={sourceCurrency}
        />
      )}

      {/* Watchlist Insights */}
      {watchlistGainers.length > 0 && (
        <HorizontalSection
          title="Watchlist Gainers"
          subtitle="From your watchlist"
          icon={Star}
          iconColor="bg-primary/10 text-primary"
          badge="Your picks"
          items={watchlistGainers}
          sourceCurrency={sourceCurrency}
        />
      )}

      {watchlistLosers.length > 0 && (
        <HorizontalSection
          title="Watchlist Losers"
          subtitle="From your watchlist"
          icon={Star}
          iconColor="bg-loss/10 text-loss"
          badge="Your picks"
          items={watchlistLosers}
          sourceCurrency={sourceCurrency}
        />
      )}

      {/* High Volatility */}
      {!loading && highVolatility.length > 0 && (
        <HorizontalSection
          title="High Volatility"
          subtitle="Stocks with large price swings"
          icon={Activity}
          iconColor="bg-destructive/10 text-destructive"
          badge="Price swings"
          items={highVolatility}
          sourceCurrency={sourceCurrency}
        />
      )}

      {/* Learn & Explore */}
      <LearnSection />

      {/* Disclaimer */}
      <div className="glass-surface rounded-2xl p-3">
        <p className="text-[9px] text-muted-foreground/40 leading-relaxed text-center">
          Data shown is for informational purposes only and does not constitute financial advice, recommendations, or solicitation. 
          Past performance is not indicative of future results. Always consult a qualified financial advisor before making investment decisions.
        </p>
      </div>
    </div>
  );
}

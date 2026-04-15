import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { Search, Wallet, Zap, Star, Briefcase, Globe, Compass, TrendingUp, TrendingDown, ArrowUpRight, ArrowDownRight, ChevronRight, X } from 'lucide-react';
import { useTradingStore } from '@/stores/tradingStore';
import { useIsMobile } from '@/hooks/use-mobile';
import { useAuth } from '@/contexts/AuthContext';
import { useCredits } from '@/hooks/useCredits';
import ExploreStocks from '@/components/ExploreStocks';
import MarketRegionToggle from '@/components/MarketRegionToggle';
import PullToRefresh from '@/components/PullToRefresh';
import Watchlist from '@/components/Watchlist';
import Positions from '@/components/Positions';
import TradeHistory from '@/components/TradeHistory';
import TradePanel from '@/components/TradePanel';
import PortfolioSummary from '@/components/PortfolioSummary';
import TopPerformers from '@/components/TopPerformers';
import GuidedTour from '@/components/GuidedTour';
import TopBar from '@/components/TopBar';
import TradingChart from '@/components/TradingChart';
import { Link } from 'react-router-dom';

const TABS = [
  { key: 'explore', label: 'Explore', icon: Compass },
  { key: 'watchlist', label: 'Watchlist', icon: Star },
  { key: 'holdings', label: 'Holdings', icon: Briefcase },
  { key: 'exchange', label: 'Exchange', icon: Globe },
] as const;

type TabKey = typeof TABS[number]['key'];

function useIsLandscape() {
  const [landscape, setLandscape] = useState(
    typeof window !== 'undefined' ? window.innerWidth > window.innerHeight : false
  );
  useEffect(() => {
    const check = () => setLandscape(window.innerWidth > window.innerHeight);
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', () => setTimeout(check, 200));
    return () => { window.removeEventListener('resize', check); };
  }, []);
  return landscape;
}

const Index = () => {
  const navigate = useNavigate();
  const { loadFromDB, positions, trades, loadUserWatchlist, watchlist, marketRegion } = useTradingStore();
  const isMobile = useIsMobile();
  const isLandscape = useIsLandscape();
  const { user } = useAuth();
  const { credits } = useCredits();
  const [activeTab, setActiveTab] = useState<TabKey>('explore');
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const isLowCredits = credits !== null && credits <= 4;

  useEffect(() => {
    loadFromDB();
    if (Capacitor.isNativePlatform()) {
      import('@capacitor/screen-orientation').then(({ ScreenOrientation }) => {
        ScreenOrientation.lock({ orientation: 'portrait' }).catch(() => {});
      });
      return () => {
        import('@capacitor/screen-orientation').then(({ ScreenOrientation }) => {
          ScreenOrientation.unlock().catch(() => {});
        });
      };
    }
  }, []);

  const handleRefresh = useCallback(async () => {
    const refreshExplore = (ExploreStocks as any).__refresh;
    await Promise.all([refreshExplore?.(), loadUserWatchlist()]);
  }, [loadUserWatchlist]);

  // Search results from watchlist master
  const filteredWatchlist = searchQuery
    ? watchlist.filter(w =>
        w.symbol.toLowerCase().includes(searchQuery.toLowerCase()) ||
        w.name.toLowerCase().includes(searchQuery.toLowerCase())
      )
    : [];

  const userInitial = user?.email?.charAt(0).toUpperCase() || 'U';

  // Desktop layout
  if (!isMobile) {
    return (
      <div className="flex flex-col h-[100dvh] overflow-hidden bg-background">
        <TopBar />
        <div className="flex-1 flex flex-col gap-3 p-3 overflow-hidden">
          <div className="flex items-center gap-3">
            <div className="flex-1" data-tour="portfolio"><PortfolioSummary /></div>
            <MarketRegionToggle />
          </div>
          <div className="flex-1 flex gap-3 min-h-0">
            <div className="w-64 flex-shrink-0" data-tour="watchlist"><Watchlist /></div>
            <div className="flex-1 flex flex-col gap-3 min-w-0">
              <div className="flex-1 min-h-0 rounded-2xl overflow-hidden" data-tour="chart">
                <TradingChart minimal />
              </div>
              <div className="grid grid-cols-2 gap-3 flex-shrink-0" style={{ maxHeight: '180px' }}>
                <div className="rounded-2xl bg-card/40 overflow-hidden"><Positions /></div>
                <div className="rounded-2xl bg-card/40 overflow-hidden"><TradeHistory /></div>
              </div>
            </div>
            <div className="w-72 flex-shrink-0 flex flex-col gap-3 min-h-0 overflow-y-auto scrollbar-thin">
              <div className="flex-shrink-0" data-tour="trade-panel"><TradePanel /></div>
            </div>
          </div>
        </div>
        <GuidedTour />
      </div>
    );
  }

  // Mobile landscape
  if (isLandscape) {
    return (
      <div className="flex flex-col h-[100dvh] overflow-hidden safe-area-top bg-background">
        <div className="flex-1 flex gap-1 p-1.5 min-h-0 overflow-y-auto scrollbar-thin">
          <div className="flex-1 flex flex-col gap-3">
            <PortfolioSummary />
            <TradePanel />
            <Positions />
          </div>
        </div>
        <GuidedTour />
      </div>
    );
  }

  // ─── MOBILE PORTRAIT (Shopping-style) ───
  return (
    <div className="flex flex-col h-[100dvh] overflow-hidden bg-background">
      {/* Sticky Header: Search + Profile */}
      <div className="flex-shrink-0 sticky top-0 z-30 bg-background/80 backdrop-blur-xl border-b border-border/10 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="px-4 pb-2 pt-1">
          {/* Top row: Logo + Credits + Profile */}
          <div className="flex items-center justify-between mb-2.5">
            <div className="flex items-center gap-1.5">
              <div className="p-1 rounded-lg bg-primary/10">
                <Zap className="w-4 h-4 text-primary" />
              </div>
              <span className="text-base font-bold text-foreground tracking-tight">AlgoInsight</span>
            </div>
            <div className="flex items-center gap-2">
              <MarketRegionToggle />
              <Link to="/credits" className={`flex items-center gap-1 px-2.5 py-1.5 rounded-full transition-all ${
                isLowCredits ? 'bg-warning/10 text-warning' : 'bg-primary/10 text-primary'
              }`}>
                <Zap className="w-3 h-3" />
                <span className="text-[11px] font-mono font-bold">{credits === null ? '…' : credits}</span>
              </Link>
              <Link to="/credits" className="flex items-center justify-center w-8 h-8 rounded-full bg-primary/10">
                <span className="text-xs font-bold text-primary">{userInitial}</span>
              </Link>
            </div>
          </div>

          {/* Search Bar */}
          <div className="relative">
            <div className={`flex items-center gap-2.5 bg-card/60 rounded-2xl px-4 py-3 transition-all border ${
              searchFocused ? 'border-primary/30 bg-card/80' : 'border-transparent'
            }`}>
              <Search className="w-4 h-4 text-muted-foreground/40 flex-shrink-0" />
              <input
                type="text"
                placeholder="Search stocks (e.g. Reliance, Tesla)"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 200)}
                className="bg-transparent text-sm text-foreground placeholder:text-muted-foreground/30 outline-none flex-1"
              />
              {searchQuery && (
                <button onClick={() => setSearchQuery('')} className="p-0.5">
                  <X className="w-3.5 h-3.5 text-muted-foreground/40" />
                </button>
              )}
            </div>

            {/* Search results dropdown */}
            {searchFocused && searchQuery && (
              <div className="absolute top-full left-0 right-0 mt-1 bg-card/95 backdrop-blur-xl rounded-2xl border border-border/20 shadow-2xl shadow-black/40 z-50 max-h-[300px] overflow-y-auto">
                {filteredWatchlist.length > 0 ? (
                  filteredWatchlist.slice(0, 8).map(item => (
                    <button
                      key={item.symbol}
                      onMouseDown={() => navigate(`/stock/${item.symbol}`)}
                      className="w-full flex items-center justify-between px-4 py-3 hover:bg-muted/20 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center">
                          <span className="text-[10px] font-bold text-primary font-mono">{item.symbol.slice(0, 3)}</span>
                        </div>
                        <div className="text-left">
                          <p className="text-sm font-semibold text-foreground">{item.symbol}</p>
                          <p className="text-[10px] text-muted-foreground/50 truncate max-w-[180px]">{item.name}</p>
                        </div>
                      </div>
                      {item.price > 0 && (
                        <div className="text-right">
                          <p className="text-xs font-mono font-semibold text-foreground">₹{item.price.toLocaleString('en-IN', { maximumFractionDigits: 1 })}</p>
                          <p className={`text-[10px] font-mono ${item.changePercent >= 0 ? 'text-gain' : 'text-loss'}`}>
                            {item.changePercent >= 0 ? '+' : ''}{item.changePercent.toFixed(2)}%
                          </p>
                        </div>
                      )}
                    </button>
                  ))
                ) : (
                  <div className="px-4 py-6 text-center text-sm text-muted-foreground/40">
                    No stocks found. Try a different search.
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Tab Pills */}
          <div className="flex gap-1.5 mt-2.5 pb-0.5 overflow-x-auto scrollbar-thin">
            {TABS.map(tab => {
              const isActive = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  onClick={() => setActiveTab(tab.key)}
                  className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-[12px] font-semibold whitespace-nowrap transition-all duration-200 ${
                    isActive
                      ? 'bg-primary text-primary-foreground shadow-md shadow-primary/20'
                      : 'bg-card/50 text-muted-foreground/60 hover:bg-card/80 hover:text-foreground/80'
                  }`}
                >
                  <tab.icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Content */}
      <PullToRefresh onRefresh={handleRefresh} className="flex-1">
        <div className="px-4 pt-4 pb-36 space-y-5">
          {activeTab === 'explore' && <ExploreTab />}
          {activeTab === 'watchlist' && <WatchlistTab />}
          {activeTab === 'holdings' && <HoldingsTab />}
          {activeTab === 'exchange' && <ExchangeTab />}
        </div>
      </PullToRefresh>

      <GuidedTour />
    </div>
  );
};

/* ─── EXPLORE TAB ─── */
function ExploreTab() {
  const navigate = useNavigate();
  const { watchlist } = useTradingStore();

  // Watchlist preview - top 3
  const withPrices = watchlist.filter(w => w.price > 0);
  const topWatchlist = withPrices.slice(0, 3);

  return (
    <div className="space-y-6">
      {/* Top Movers (from ExploreStocks) */}
      <ExploreStocks />

      {/* Trending / Top Performers */}
      <TopPerformers />

      {/* Watchlist Preview */}
      {topWatchlist.length > 0 && (
        <div>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-1.5">
              <Star className="w-3.5 h-3.5 text-primary/60" />
              <span className="text-[13px] font-semibold text-foreground/80">Your Watchlist</span>
            </div>
            <button
              onClick={() => {/* switch to watchlist tab handled at parent level — use a workaround */}}
              className="text-[11px] text-primary/70 font-semibold flex items-center gap-0.5"
            >
              View All <ChevronRight className="w-3 h-3" />
            </button>
          </div>
          <div className="space-y-2">
            {topWatchlist.map(item => (
              <button
                key={item.symbol}
                onClick={() => navigate(`/stock/${item.symbol}`)}
                className="w-full flex items-center gap-3 p-3.5 rounded-2xl bg-card/40 hover:bg-card/60 active:scale-[0.98] transition-all duration-150"
              >
                {/* Logo placeholder */}
                <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                  <span className="text-[11px] font-bold text-primary font-mono">{item.symbol.slice(0, 3)}</span>
                </div>
                <div className="flex-1 min-w-0 text-left">
                  <p className="text-sm font-semibold text-foreground truncate">{item.symbol}</p>
                  <p className="text-[10px] text-muted-foreground/40 truncate">{item.name}</p>
                </div>
                <div className="text-right flex-shrink-0">
                  <p className="text-sm font-mono font-bold text-foreground">
                    ₹{item.price.toLocaleString('en-IN', { maximumFractionDigits: 1 })}
                  </p>
                  <div className={`flex items-center justify-end gap-0.5 text-[11px] font-mono font-semibold ${
                    item.changePercent >= 0 ? 'text-gain' : 'text-loss'
                  }`}>
                    {item.changePercent >= 0
                      ? <ArrowUpRight className="w-3 h-3" />
                      : <ArrowDownRight className="w-3 h-3" />}
                    {item.changePercent >= 0 ? '+' : ''}{item.changePercent.toFixed(2)}%
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ─── WATCHLIST TAB ─── */
function WatchlistTab() {
  return <Watchlist />;
}

/* ─── HOLDINGS TAB ─── */
function HoldingsTab() {
  return (
    <div className="space-y-5">
      <PortfolioSummary />
      <Positions />
      <TradeHistory />
      <TradePanel />
    </div>
  );
}

/* ─── EXCHANGE TAB ─── */
function ExchangeTab() {
  const { marketRegion } = useTradingStore();
  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-card/40 p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Globe className="w-4 h-4 text-primary" />
          <h3 className="text-sm font-bold text-foreground">Stock Exchange</h3>
        </div>
        <p className="text-xs text-muted-foreground/60">
          {marketRegion === 'IN' ? 'NSE / BSE — National Stock Exchange & Bombay Stock Exchange' : 'NYSE / NASDAQ — US Stock Exchanges'}
        </p>
        <div className="flex items-center justify-between">
          <MarketRegionToggle />
        </div>
      </div>
      <ExploreStocks />
      <TopPerformers />
    </div>
  );
}

export default Index;

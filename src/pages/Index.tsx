import { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { Search, Zap, Star, Briefcase, Compass, ChevronRight, ArrowUpRight, ArrowDownRight, X } from 'lucide-react';
import { motion } from 'framer-motion';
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
import FnoOptionChain from '@/components/FnoOptionChain';
import PortfolioSummary from '@/components/PortfolioSummary';
import TopPerformers from '@/components/TopPerformers';
import GuidedTour from '@/components/GuidedTour';
import TopBar from '@/components/TopBar';
import TradingChart from '@/components/TradingChart';
import StockLogo from '@/components/StockLogo';
import ProfileSidebar from '@/components/ProfileSidebar';
import AchievementIcon from '@/components/AchievementIcon';
import DesktopLayout from '@/components/DesktopLayout';
import { getAvatarPreset } from '@/lib/gamificationEngine';
import { supabase } from '@/integrations/supabase/client';

interface MasterStock {
  symbol: string;
  name: string;
  yahoo_symbol: string;
}

// Module-scoped cache so the master list (751 stocks) is fetched only once per session.
let masterStocksCache: MasterStock[] | null = null;

const TABS = [
  { key: 'explore', label: 'Explore', icon: Compass },
  { key: 'watchlist', label: 'Watchlist', icon: Star },
  { key: 'holdings', label: 'Holdings', icon: Briefcase },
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
    return () => {
      window.removeEventListener('resize', check);
    };
  }, []);
  return landscape;
}

const Index = () => {
  const navigate = useNavigate();
  const { loadFromDB, positions, trades, loadUserWatchlist, watchlist, marketRegion, assetMode, setAssetMode, setSelectedSymbol, setMarketRegion } = useTradingStore();
  const isMobile = useIsMobile();
  const isLandscape = useIsLandscape();
  const { user } = useAuth();
  const { credits } = useCredits();
  const [activeTab, setActiveTab] = useState<TabKey>('explore');
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [masterStocks, setMasterStocks] = useState<MasterStock[]>(masterStocksCache || []);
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

  // Lazy-load full master stock list (NSE + US, 751 rows) on first focus so US
  // tickers like AAPL/TSLA are searchable even when not in the user's watchlist.
  useEffect(() => {
    if (!searchFocused || masterStocksCache) return;
    (async () => {
      const { data } = await supabase
        .from('watchlist_stocks')
        .select('symbol, name, yahoo_symbol')
        .eq('is_active', true)
        .order('symbol')
        .limit(2000);
      if (data) {
        masterStocksCache = data;
        setMasterStocks(data);
      }
    })();
  }, [searchFocused]);

  const handleRefresh = useCallback(async () => {
    const refreshExplore = (ExploreStocks as typeof ExploreStocks & { __refresh?: () => Promise<void> }).__refresh;
    await Promise.all([refreshExplore?.(), loadUserWatchlist()]);
  }, [loadUserWatchlist]);

  const searchResults = searchQuery
    ? masterStocks
        .filter(s =>
          s.symbol.toLowerCase().includes(searchQuery.toLowerCase()) ||
          s.name.toLowerCase().includes(searchQuery.toLowerCase())
        )
        .slice(0, 10)
    : [];

  const watchlistMap = new Map(watchlist.map(w => [w.symbol, w]));

  const userInitial = user?.email?.charAt(0).toUpperCase() || 'U';
  const avatarPresetId = user?.user_metadata?.avatar_preset || 'default';
  const avatarPreset = getAvatarPreset(avatarPresetId);
  const modeSwitch = (
    <div className="inline-flex p-1 rounded-full bg-white/[0.04] border border-white/[0.06] backdrop-blur-xl">
      {(['stocks', 'fno'] as const).map(mode => {
        const active = assetMode === mode;
        return (
          <button
            key={mode}
            onClick={() => {
              setAssetMode(mode);
              if (mode === 'fno') { setSelectedSymbol('NIFTY 50'); setMarketRegion('IN'); }
            }}
            className="relative px-4 py-1.5 rounded-full text-[12px] font-semibold whitespace-nowrap transition-colors z-10"
            style={{ color: active ? 'hsl(var(--primary))' : 'rgba(180,195,220,0.55)' }}
          >
            {active && <motion.div layoutId="asset-mode-pill" className="absolute inset-0 rounded-full -z-10" style={{ background: 'linear-gradient(135deg, hsl(var(--primary) / 0.22), hsl(var(--primary) / 0.08))', boxShadow: '0 0 18px hsl(var(--primary) / 0.22), inset 0 0 0 1px hsl(var(--primary) / 0.28)' }} />}
            {mode === 'stocks' ? 'Stocks' : 'F&O'}
          </button>
        );
      })}
    </div>
  );

  if (!isMobile) {
    return (
      <DesktopLayout>
        <div className="flex-1 flex flex-col h-full overflow-hidden">
          {/* ── Header ── */}
          <div className="flex-shrink-0 px-8 pt-6 pb-4 border-b border-border/10">
            <div className="flex items-center gap-6 max-w-[1600px] mx-auto">
              {/* Search */}
              <div className="relative flex-1 max-w-xl">
                <div className={`flex items-center gap-3 glass-surface rounded-2xl px-5 py-3 transition-all ${
                  searchFocused ? 'border-primary/30 bg-card/60 shadow-[0_0_16px_hsl(172_66%_50%/0.1)]' : ''
                }`}>
                  <Search className="w-5 h-5 text-muted-foreground/40 flex-shrink-0" />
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
                      <X className="w-4 h-4 text-muted-foreground/40" />
                    </button>
                  )}
                </div>
                {searchFocused && searchQuery && searchResults.length > 0 && (
                  <div className="absolute top-full left-0 right-0 mt-1.5 glass-card-strong rounded-2xl shadow-2xl shadow-black/40 z-50 max-h-[360px] overflow-y-auto">
                    {searchResults.map(stock => {
                      const live = watchlistMap.get(stock.symbol);
                      const isUS = !stock.yahoo_symbol.endsWith('.NS') && !stock.yahoo_symbol.endsWith('.BO') && !stock.yahoo_symbol.startsWith('^');
                      return (
                        <button key={stock.symbol} onMouseDown={() => navigate(`/stock/${stock.symbol}`)}
                          className="w-full flex items-center justify-between px-5 py-3 hover:bg-muted/20 transition-colors">
                          <div className="flex items-center gap-3 min-w-0">
                            <StockLogo symbol={stock.symbol} name={stock.name} size="md" />
                            <div className="text-left min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p className="text-sm font-semibold text-foreground">{stock.symbol}</p>
                                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-white/[0.05] text-muted-foreground/60">
                                  {isUS ? '🇺🇸 US' : '🇮🇳 NSE'}
                                </span>
                              </div>
                              <p className="text-[10px] text-muted-foreground/50 truncate">{stock.name}</p>
                            </div>
                          </div>
                          {live && live.price > 0 && (
                            <div className="text-right flex-shrink-0 ml-3">
                              <p className="text-xs font-mono font-semibold text-foreground">
                                {isUS ? '$' : '₹'}{live.price.toLocaleString(isUS ? 'en-US' : 'en-IN', { maximumFractionDigits: 2 })}
                              </p>
                              <p className={`text-[10px] font-mono ${live.changePercent >= 0 ? 'text-gain' : 'text-loss'}`}>
                                {live.changePercent >= 0 ? '+' : ''}{live.changePercent.toFixed(2)}%
                              </p>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Tabs */}
              <div className="inline-flex p-1 rounded-full glass-surface border border-border/20">
                {TABS.map(tab => {
                  const isActive = activeTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      onClick={() => setActiveTab(tab.key)}
                      className="relative flex items-center gap-2 px-5 py-2 rounded-full text-[13px] font-semibold whitespace-nowrap transition-colors z-10"
                      style={{ color: isActive ? 'hsl(var(--primary))' : 'rgba(180,195,220,0.55)' }}
                    >
                      {isActive && (
                        <motion.div
                          layoutId="desktop-tab-pill"
                          transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                          className="absolute inset-0 rounded-full -z-10"
                          style={{
                            background: 'linear-gradient(135deg, hsl(var(--primary) / 0.22), hsl(var(--primary) / 0.08))',
                            boxShadow: '0 0 18px hsl(var(--primary) / 0.22), inset 0 0 0 1px hsl(var(--primary) / 0.28)',
                          }}
                        />
                      )}
                      <tab.icon className="w-4 h-4" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>
              {modeSwitch}

              {/* Right: region + credits + profile */}
              <div className="flex items-center gap-3 flex-shrink-0">
                <MarketRegionToggle />
                <Link to="/credits" className={`flex items-center gap-1.5 px-3 py-2 rounded-full transition-all ${
                  isLowCredits ? 'bg-warning/10 text-warning' : 'bg-primary/10 text-primary'
                }`}>
                  <Zap className="w-3.5 h-3.5" />
                  <span className="text-xs font-mono font-bold">{credits === null ? '…' : credits}</span>
                </Link>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(true)}
                  className="relative flex items-center justify-center w-9 h-9 rounded-full active:scale-95 transition-transform"
                  style={{ background: 'hsl(var(--primary) / 0.15)' }}
                >
                  <div className={`w-full h-full rounded-full bg-gradient-to-br ${avatarPreset.gradient} flex items-center justify-center`}>
                    <AchievementIcon name={avatarPreset.icon} className="w-4.5 h-4.5 text-primary" />
                  </div>
                  <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-gain border-2 border-background shadow-[0_0_6px_hsl(142_71%_45%/0.4)]" />
                </button>
              </div>
            </div>
          </div>

          {/* ── Body: 2-column ── */}
          <div className="flex-1 min-h-0 flex gap-6 px-8 py-6 max-w-[1600px] mx-auto w-full overflow-hidden">
            {/* Left: active tab content */}
            <div className="flex-1 min-w-0 overflow-y-auto scrollbar-thin pr-2">
                  {activeTab === 'explore' && (assetMode === 'fno' ? <FnoOptionChain /> : <DesktopExploreTab />)}
                  {activeTab === 'watchlist' && (assetMode === 'fno' ? <FnoOptionChain /> : <Watchlist />)}
              {activeTab === 'holdings' && (
                <div className="space-y-6">
                  {modeSwitch}
                  <PortfolioSummary />
                  <Positions />
                </div>
              )}
            </div>

            {/* Right: India Movers sticky panel */}
            <div className="w-[320px] 2xl:w-[360px] flex-shrink-0 overflow-y-auto scrollbar-thin">
              <div className="sticky top-0 space-y-5">
                <TopPerformers />
              </div>
            </div>
          </div>
        </div>

        <GuidedTour />
        <ProfileSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      </DesktopLayout>
    );
  }

  if (isLandscape) {
    return (
      <div className="flex flex-col h-[100dvh] overflow-hidden safe-area-top bg-background">
        <div className="flex-1 flex gap-1 p-1.5 min-h-0 overflow-y-auto scrollbar-thin">
          <div className="flex-1 flex flex-col gap-3">
            <PortfolioSummary />
            {modeSwitch}
            {assetMode === 'fno' && <FnoOptionChain />}
            <TradePanel />
            <Positions />
          </div>
        </div>
        <GuidedTour />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[100dvh] overflow-hidden bg-background">
      <div className="flex-shrink-0 sticky top-0 z-30 glass-card-strong border-0 border-b border-border/10 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="px-4 pb-2 pt-1">
          <div className="flex items-center justify-between mb-2.5">
            <div className="flex items-center gap-1.5">
              <div className="p-1 rounded-lg bg-primary/10">
                <Zap className="w-4 h-4 text-primary" />
              </div>
              <span className="text-base font-bold text-foreground tracking-tight">AlgoInsight</span>
            </div>
            <div className="flex items-center gap-2">
              <Link to="/credits" className={`flex items-center gap-1 px-2.5 py-1.5 rounded-full transition-all ${
                isLowCredits ? 'bg-warning/10 text-warning' : 'bg-primary/10 text-primary'
              }`}>
                <Zap className="w-3 h-3" />
                <span className="text-[11px] font-mono font-bold">{credits === null ? '…' : credits}</span>
              </Link>
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="relative flex items-center justify-center w-8 h-8 rounded-full active:scale-95 transition-transform"
                style={{ background: 'hsl(var(--primary) / 0.15)' }}
              >
                <div className={`w-full h-full rounded-full bg-gradient-to-br ${avatarPreset.gradient} flex items-center justify-center`}>
                  <AchievementIcon name={avatarPreset.icon} className="w-4 h-4 text-primary" />
                </div>
                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-gain border-2 border-background shadow-[0_0_6px_hsl(142_71%_45%/0.4)]" />
              </button>
            </div>
          </div>

          <div className="relative">
            <div className={`flex items-center gap-2.5 glass-surface rounded-2xl px-4 py-3 transition-all ${
              searchFocused ? 'border-primary/30 bg-card/60 shadow-[0_0_12px_hsl(172_66%_50%/0.08)]' : ''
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

            {searchFocused && searchQuery && (
              <div className="absolute top-full left-0 right-0 mt-1 glass-card-strong rounded-2xl shadow-2xl shadow-black/40 z-50 max-h-[320px] overflow-y-auto">
                {searchResults.length > 0 ? (
                  searchResults.map(stock => {
                    const live = watchlistMap.get(stock.symbol);
                    const isUS = !stock.yahoo_symbol.endsWith('.NS')
                      && !stock.yahoo_symbol.endsWith('.BO')
                      && !stock.yahoo_symbol.startsWith('^');
                    return (
                      <button
                        key={stock.symbol}
                        onMouseDown={() => navigate(`/stock/${stock.symbol}`)}
                        className="w-full flex items-center justify-between px-4 py-3 hover:bg-muted/20 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <StockLogo symbol={stock.symbol} name={stock.name} size="md" />
                          <div className="text-left min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="text-sm font-semibold text-foreground">{stock.symbol}</p>
                              <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-white/[0.05] text-muted-foreground/60">
                                {isUS ? '🇺🇸 US' : '🇮🇳 NSE'}
                              </span>
                            </div>
                            <p className="text-[10px] text-muted-foreground/50 truncate max-w-[180px]">{stock.name}</p>
                          </div>
                        </div>
                        {live && live.price > 0 && (
                          <div className="text-right flex-shrink-0">
                            <p className="text-xs font-mono font-semibold text-foreground">
                              {isUS ? '$' : '₹'}{live.price.toLocaleString(isUS ? 'en-US' : 'en-IN', { maximumFractionDigits: 2 })}
                            </p>
                            <p className={`text-[10px] font-mono ${live.changePercent >= 0 ? 'text-gain' : 'text-loss'}`}>
                              {live.changePercent >= 0 ? '+' : ''}{live.changePercent.toFixed(2)}%
                            </p>
                          </div>
                        )}
                      </button>
                    );
                  })
                ) : masterStocks.length === 0 ? (
                  <div className="px-4 py-6 text-center text-sm text-muted-foreground/40">Loading…</div>
                ) : (
                  <div className="px-4 py-6 text-center text-sm text-muted-foreground/40">
                    No stocks found. Try a different search.
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="mt-3 pb-0.5">
            <div className="mb-2">{modeSwitch}</div>
            <div className="relative inline-flex p-1 rounded-full bg-white/[0.04] border border-white/[0.06] backdrop-blur-xl">
              {TABS.map(tab => {
                const isActive = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    onClick={() => setActiveTab(tab.key)}
                    className="relative flex items-center gap-1.5 px-4 py-1.5 rounded-full text-[12px] font-semibold whitespace-nowrap transition-colors z-10"
                    style={{ color: isActive ? 'hsl(var(--primary))' : 'rgba(180,195,220,0.55)' }}
                  >
                    {isActive && (
                      <motion.div
                        layoutId="home-tab-pill"
                        transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                        className="absolute inset-0 rounded-full -z-10"
                        style={{
                          background: 'linear-gradient(135deg, hsl(var(--primary) / 0.22), hsl(var(--primary) / 0.08))',
                          boxShadow: '0 0 18px hsl(var(--primary) / 0.22), inset 0 0 0 1px hsl(var(--primary) / 0.28)',
                        }}
                      />
                    )}
                    <tab.icon className="w-3.5 h-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <PullToRefresh onRefresh={handleRefresh} className="flex-1">
        <div className="px-4 pt-4 pb-36 space-y-5">
          {activeTab === 'explore' && (assetMode === 'fno' ? <FnoOptionChain /> : <ExploreTab />)}
          {activeTab === 'watchlist' && (assetMode === 'fno' ? <FnoOptionChain /> : <Watchlist />)}
          {activeTab === 'holdings' && (
            <div className="space-y-5">
              <PortfolioSummary />
              <Positions />
              <TradeHistory />
            </div>
          )}
        </div>
      </PullToRefresh>

      <GuidedTour />
      <ProfileSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
    </div>
  );
};

function DesktopExploreTab() {
  return (
    <div className="space-y-6">
      <ExploreStocks />
    </div>
  );
}

function ExploreTab() {
  const navigate = useNavigate();
  const { watchlist } = useTradingStore();

  const withPrices = watchlist.filter(w => w.price > 0);
  const topWatchlist = withPrices.slice(0, 3);

  return (
    <div className="space-y-6">
      <ExploreStocks />
      <TopPerformers />

      {topWatchlist.length > 0 && (
        <div>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-1.5">
              <Star className="w-3.5 h-3.5 text-primary/60" />
              <span className="text-[13px] font-semibold text-foreground/80">Your Watchlist</span>
            </div>
            <button className="text-[11px] text-primary/70 font-semibold flex items-center gap-0.5">
              View All <ChevronRight className="w-3 h-3" />
            </button>
          </div>
          <div className="space-y-2">
            {topWatchlist.map(item => (
              <button
                key={item.symbol}
                onClick={() => navigate(`/stock/${item.symbol}`)}
                className="w-full flex items-center gap-3 p-3.5 rounded-2xl glass-surface card-interactive hover:bg-card/50"
              >
                <StockLogo symbol={item.symbol} name={item.name} size="md" />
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

export default Index;

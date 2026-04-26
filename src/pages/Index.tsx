import { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { Search, Zap, Star, Briefcase, Compass, ChevronRight, ArrowUpRight, ArrowDownRight, X, Activity, BarChart3, Gauge, Radio } from 'lucide-react';
import { motion } from 'framer-motion';
import { useTradingStore } from '@/stores/tradingStore';
import { useIsMobile } from '@/hooks/use-mobile';
import { useAuth } from '@/contexts/AuthContext';
import { useCredits } from '@/hooks/useCredits';
import ExploreStocks from '@/components/ExploreStocks';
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
import StockLogo from '@/components/StockLogo';
import ProfileSidebar from '@/components/ProfileSidebar';
import NotificationCenter from '@/components/NotificationCenter';
import AchievementIcon from '@/components/AchievementIcon';
import DesktopLayout from '@/components/DesktopLayout';
import { getAvatarPreset } from '@/lib/gamificationEngine';
import { supabase } from '@/integrations/supabase/client';
import { useAndroidStatusBar } from '@/hooks/useAndroidStatusBar';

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

const DESKTOP_TABS = TABS.filter(tab => tab.key !== 'watchlist');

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
  useAndroidStatusBar();
  const navigate = useNavigate();
  const { loadFromDB, positions, trades, loadUserWatchlist, watchlist, marketRegion } = useTradingStore();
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
    const refreshExplore = (ExploreStocks as any).__refresh;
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
                {DESKTOP_TABS.map(tab => {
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

              {/* Right: region + credits + profile */}
              <div className="flex items-center gap-3 flex-shrink-0">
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

          {/* ── Market overview strip ── */}
          <div className="flex-shrink-0 px-8 pt-5 max-w-[1600px] mx-auto w-full">
            <MarketOverviewStrip />
          </div>

          {/* ── Body: 12-column trading workspace ── */}
          <div className="flex-1 min-h-0 grid grid-cols-12 gap-5 px-8 py-5 max-w-[1600px] mx-auto w-full overflow-hidden">
            <div className="col-span-9 min-w-0 overflow-y-auto scrollbar-thin pr-1">
              {activeTab === 'explore' && <DesktopExploreTab />}
              {activeTab === 'holdings' && (
                <div className="grid grid-cols-12 gap-5">
                  <div className="col-span-4"><PortfolioSummary /></div>
                  <div className="col-span-8"><Positions /></div>
                  <div className="col-span-12"><TradeHistory /></div>
                </div>
              )}
            </div>

            <div className="col-span-3 min-w-0 overflow-y-auto scrollbar-thin">
              <div className="sticky top-0 space-y-4">
                <RightMarketPanel />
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
              <NotificationCenter />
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
          {activeTab === 'explore' && <ExploreTab />}
          {activeTab === 'watchlist' && <Watchlist />}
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
    <div className="grid grid-cols-12 gap-5 animate-fade-in">
      <div className="col-span-4"><PortfolioSummary /></div>
      <div className="col-span-4"><MarketPulseCard /></div>
      <div className="col-span-4"><SessionDepthCard /></div>
      <div className="col-span-8"><ExploreStocks /></div>
      <div className="col-span-4"><HeatmapPanel /></div>
    </div>
  );
}

function MiniSparkline({ positive = true }: { positive?: boolean }) {
  const points = positive ? '2,24 16,18 30,20 44,10 58,13 72,6 86,8' : '2,7 16,12 30,9 44,18 58,16 72,25 86,21';
  return (
    <svg viewBox="0 0 88 30" className="h-8 w-full overflow-visible" aria-hidden="true">
      <polyline points={points} fill="none" stroke={positive ? 'hsl(var(--gain))' : 'hsl(var(--loss))'} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MarketOverviewStrip() {
  const items = [
    { label: 'NIFTY 50', value: '24,812.30', change: '+0.42%', up: true },
    { label: 'SENSEX', value: '81,904.70', change: '+0.31%', up: true },
    { label: 'NASDAQ', value: '19,682.10', change: '-0.18%', up: false },
    { label: 'USD/INR', value: '₹85.48', change: '+0.06%', up: true },
  ];

  return (
    <div className="grid grid-cols-12 gap-3">
      <div className="col-span-3 rounded-2xl glass-card-strong border border-border/30 px-4 py-3">
        <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/60">
          <Radio className="h-3.5 w-3.5 text-gain animate-pulse" /> Market Open
        </div>
        <p className="mt-1 font-mono text-lg font-bold text-foreground">Live NSE · US pre-market</p>
      </div>
      {items.map(item => (
        <div key={item.label} className="col-span-2 rounded-2xl glass-surface border border-border/20 px-4 py-3 hover:bg-card/50 transition-colors">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/50">{item.label}</p>
              <p className="mt-1 font-mono text-base font-bold text-foreground">{item.value}</p>
            </div>
            <span className={`font-mono text-[11px] font-bold ${item.up ? 'text-gain' : 'text-loss'}`}>{item.change}</span>
          </div>
          <MiniSparkline positive={item.up} />
        </div>
      ))}
      <div className="col-span-1 rounded-2xl glass-surface border border-primary/20 px-3 py-3 text-center shadow-[0_0_18px_hsl(var(--primary)/0.08)]">
        <Gauge className="mx-auto h-5 w-5 text-primary" />
        <p className="mt-1 font-mono text-[11px] font-bold text-primary">AI</p>
      </div>
    </div>
  );
}

function MarketPulseCard() {
  const { watchlist } = useTradingStore();
  const priced = watchlist.filter(w => w.price > 0);
  const gainers = priced.filter(w => w.changePercent >= 0).length;
  const breadth = priced.length ? Math.round((gainers / priced.length) * 100) : 58;
  return (
    <div className="h-full rounded-3xl glass-card-strong border border-border/30 p-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/50">Market Pulse</p>
          <p className="mt-1 font-mono text-2xl font-bold text-foreground">{breadth}%</p>
        </div>
        <Activity className="h-5 w-5 text-primary" />
      </div>
      <MiniSparkline positive={breadth >= 50} />
      <div className="mt-2 grid grid-cols-2 gap-2 text-[10px] font-mono">
        <span className="rounded-xl bg-gain/10 px-2 py-1 text-gain">{gainers} advancing</span>
        <span className="rounded-xl bg-loss/10 px-2 py-1 text-loss">{Math.max(0, priced.length - gainers)} declining</span>
      </div>
    </div>
  );
}

function SessionDepthCard() {
  return (
    <div className="h-full rounded-3xl glass-card-strong border border-border/30 p-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/50">Session Depth</p>
          <p className="mt-1 font-mono text-2xl font-bold text-foreground">₹1.8Cr</p>
        </div>
        <BarChart3 className="h-5 w-5 text-primary" />
      </div>
      <div className="mt-4 flex h-10 items-end gap-1.5">
        {[32, 56, 44, 72, 61, 84, 48, 68, 76].map((h, i) => (
          <span key={i} className="flex-1 rounded-t bg-primary/25" style={{ height: `${h}%` }} />
        ))}
      </div>
      <p className="mt-3 text-[10px] text-muted-foreground/50">Virtual turnover across simulated positions</p>
    </div>
  );
}

function HeatmapPanel() {
  const cells = ['IT', 'BANK', 'AUTO', 'FMCG', 'ENERGY', 'METAL', 'PHARMA', 'REALTY', 'MIDCAP'];
  return (
    <div className="rounded-3xl glass-card-strong border border-border/30 p-4">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <p className="text-[13px] font-bold text-foreground">Sector Heatmap</p>
          <p className="text-[10px] font-mono text-muted-foreground/45">Momentum snapshot</p>
        </div>
        <span className="rounded-full bg-primary/10 px-2 py-1 text-[10px] font-bold text-primary">LIVE</span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {cells.map((cell, i) => {
          const up = i % 4 !== 1;
          return <div key={cell} className={`rounded-2xl p-3 ${up ? 'bg-gain/10 text-gain' : 'bg-loss/10 text-loss'}`}>
            <p className="text-[10px] font-bold">{cell}</p>
            <p className="font-mono text-[12px] font-bold">{up ? '+' : '-'}{(0.2 + i * 0.17).toFixed(2)}%</p>
          </div>;
        })}
      </div>
    </div>
  );
}

function RightMarketPanel() {
  return (
    <>
      <Watchlist />
      <TopPerformers />
    </>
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

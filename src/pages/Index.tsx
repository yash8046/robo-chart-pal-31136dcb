import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { bumpCounter } from '@/lib/trackCounter';
import { formatPrice } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { Link, useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { Search, Zap, Star, Briefcase, Compass, ChevronRight, ArrowUpRight, ArrowDownRight, X, BarChart3 } from 'lucide-react';
import { motion } from 'framer-motion';
import { useTradingStore } from '@/stores/tradingStore';
import { useIsMobile } from '@/hooks/use-mobile';
import { useAuth } from '@/contexts/AuthContext';
import { useCredits } from '@/hooks/useCredits';
import ExploreStocks from '@/components/ExploreStocks';
import BannerAdSlot from '@/components/ads/BannerAdSlot';
import Watchlist from '@/components/Watchlist';
import Positions from '@/components/Positions';
import OpenOrders from '@/components/OpenOrders';
import UpcomingSips from '@/components/UpcomingSips';
import TradeHistory from '@/components/TradeHistory';
import TradePanel from '@/components/TradePanel';
import PortfolioSummary from '@/components/PortfolioSummary';
import TopPerformers from '@/components/TopPerformers';

import MarketClosedBanner from '@/components/MarketClosedBanner';
import TradingChart from '@/components/TradingChart';
import StockLogo from '@/components/StockLogo';
import MarketIndices from '@/components/MarketIndices';
import RecentlyViewedStocks from '@/components/RecentlyViewedStocks';
import RecommendedForYou from '@/components/RecommendedForYou';
import MarketInsightsSection from '@/components/MarketInsightsSection';
import ProfileSidebar from '@/components/ProfileSidebar';
import { promptAuth } from '@/lib/guestMode';

// RegionOnboarding removed — region selection now lives inside OnboardingFlow.
import { useUserRegion } from '@/hooks/useUserRegion';
import NotificationCenter from '@/components/NotificationCenter';
import DailyMissionsButton from '@/components/DailyMissionsButton';
import AchievementIcon from '@/components/AchievementIcon';
import DesktopLayout from '@/components/DesktopLayout';
import { getAvatarPreset } from '@/lib/gamificationEngine';
import { getCurrentAvatarPresetId } from '@/lib/currentAvatar';
import { supabase } from '@/integrations/supabase/client';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { useAndroidStatusBar } from '@/hooks/useAndroidStatusBar';
import { useFeatureEnabled } from '@/lib/featureFlags';
import BrandLogo from '@/components/BrandLogo';
import BrandWordmark from '@/components/BrandWordmark';

interface MasterStock {
  symbol: string;
  name: string;
  yahoo_symbol: string;
}

type SearchableStock = MasterStock & { keywords?: string[] };

// Module-scoped cache so the master list (751 stocks) is fetched only once per session.
let masterStocksCache: MasterStock[] | null = null;
let commodityRowsCache: SearchableStock[] | null = null;

const MOBILE_TABS = [
  { key: 'explore', label: 'Explore', icon: Compass },
  { key: 'watchlist', label: 'Watchlist', icon: Star },
  { key: 'holdings', label: 'Holdings', icon: Briefcase },
] as const;

const DESKTOP_TABS = [
  { key: 'explore', label: 'Explore', icon: Compass },
  { key: 'holdings', label: 'Holdings', icon: Briefcase },
] as const;

const isUSStockRow = (stock: MasterStock) => !stock.yahoo_symbol.endsWith('.NS') && !stock.yahoo_symbol.endsWith('.BO') && !stock.yahoo_symbol.startsWith('^');

// Offline fallback only — the live list comes from the remote catalog
// (watchlist_stocks where stock_type = 'commodity'), so new assets never
// require an app update.
const COMMODITY_FALLBACK_ROWS: SearchableStock[] = [
  { symbol: 'GC=F', name: 'Gold (XAU/USD)', yahoo_symbol: 'GC=F', keywords: ['gold', 'xauusd', 'xau/usd', 'gc=f', 'gcf'] },
  { symbol: 'SI=F', name: 'Silver (XAG/USD)', yahoo_symbol: 'SI=F', keywords: ['silver', 'xagusd', 'si=f'] },
  { symbol: 'PL=F', name: 'Platinum', yahoo_symbol: 'PL=F', keywords: ['platinum', 'pl=f'] },
  { symbol: 'PA=F', name: 'Palladium', yahoo_symbol: 'PA=F', keywords: ['palladium', 'pa=f'] },
];



const getHomeTabClass = (isActive: boolean, size: 'desktop' | 'mobile') => `relative flex items-center ${size === 'desktop' ? 'gap-2 px-5 py-2 text-[13px]' : 'gap-1.5 px-4 py-1.5 text-[12px]'} rounded-full font-semibold whitespace-nowrap transition-colors duration-200 ease-out z-10 active:scale-[0.98] ${
  isActive
    ? 'text-primary'
    : 'text-muted-foreground hover:text-foreground'
}`;

type TabKey = typeof MOBILE_TABS[number]['key'];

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

function useIsCompactDesktop() {
  const [compact, setCompact] = useState(
    typeof window !== 'undefined' ? window.innerWidth < 1280 : false
  );

  useEffect(() => {
    const check = () => setCompact(window.innerWidth < 1280);
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  return compact;
}

const Index = () => {
  useActiveCurrency();
  useAndroidStatusBar();
  const navigate = useNavigate();
  const { loadFromDB, checkLimitOrders, positions, trades, watchlist, marketRegion } = useTradingStore(useShallow((s) => ({ loadFromDB: s.loadFromDB, checkLimitOrders: s.checkLimitOrders, positions: s.positions, trades: s.trades, watchlist: s.watchlist, marketRegion: s.marketRegion })));
  const isMobile = useIsMobile();
  const isLandscape = useIsLandscape();
  const isCompactDesktop = useIsCompactDesktop();
  const isPhoneLandscape = isMobile && isLandscape && typeof window !== 'undefined' && window.innerHeight < 520;
  const { user, isGuest } = useAuth();
  const { credits } = useCredits();
  const [activeTab, setActiveTab] = useState<TabKey>('explore');
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Count a "search use" once per settled query (debounced), not per keystroke.
  const lastCountedSearchRef = useRef('');
  useEffect(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return;
    const t = setTimeout(() => {
      if (lastCountedSearchRef.current === q) return;
      lastCountedSearchRef.current = q;
      bumpCounter('search_uses');
    }, 800);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [masterStocks, setMasterStocks] = useState<MasterStock[]>(masterStocksCache || []);
  const [commodityRows, setCommodityRows] = useState<SearchableStock[]>(commodityRowsCache || COMMODITY_FALLBACK_ROWS);
  const usMarketEnabled = useFeatureEnabled('us_market_enabled');
  const isLowCredits = credits !== null && credits <= 4;
  const userRegion = useUserRegion();
  
  const needsOnboarding = !userRegion.loading && !userRegion.region_chosen_at && trades.length === 0 && positions.length === 0;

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

  useEffect(() => {
    // Initial hydrate only. Live updates come from:
    //  - <LimitOrderWatcher /> (realtime `limit_orders` subscription + 30s fallback poll)
    //  - Paper trade mutations already call loadFromDB() directly.
    // A 60s polling loop here was duplicating both channels.
    loadFromDB();
  }, [loadFromDB]);

  useEffect(() => {
    // Watchlist tab is mobile-only; on desktop/iPad it lives in the sticky sidebar.
    if (!isMobile && activeTab === 'watchlist') {
      setActiveTab('explore');
    }
  }, [isMobile, activeTab]);


  // Lazy-load full master catalog (NSE + US + commodities) on first focus so
  // newly added assets are searchable without shipping an app update.
  useEffect(() => {
    if (!searchFocused || masterStocksCache) return;
    (async () => {
      const { data } = await supabase
        .from('watchlist_stocks')
        .select('symbol, name, yahoo_symbol, stock_type, search_keywords')
        .eq('is_active', true)
        .order('symbol')
        .limit(3000);
      if (data) {
        const rows = data as any[];
        const commodities: SearchableStock[] = rows
          .filter(r => r.stock_type === 'commodity')
          .map(r => ({
            symbol: r.symbol,
            name: r.name,
            yahoo_symbol: r.yahoo_symbol,
            keywords: [
              ...(Array.isArray(r.search_keywords) ? r.search_keywords : []),
              String(r.symbol || '').toLowerCase(),
              String(r.name || '').toLowerCase(),
            ],
          }));
        const stocks: MasterStock[] = rows
          .filter(r => r.stock_type !== 'commodity')
          .map(r => ({ symbol: r.symbol, name: r.name, yahoo_symbol: r.yahoo_symbol }));
        masterStocksCache = stocks;
        commodityRowsCache = commodities.length ? commodities : COMMODITY_FALLBACK_ROWS;
        setMasterStocks(stocks);
        setCommodityRows(commodityRowsCache);
      }
    })();
  }, [searchFocused]);

  // Commodities (metals) are always searchable regardless of region toggle.
  const commodityMatches = searchQuery
    ? commodityRows.filter(row => {
        const q = searchQuery.toLowerCase().replace(/[^a-z0-9]/g, '');
        return (row.keywords || []).some(k => String(k).replace(/[^a-z0-9]/g, '').includes(q));
      }).map(({ keywords, ...row }) => row)
    : [];


  const searchResults = searchQuery
    ? [
        ...commodityMatches,
        ...masterStocks
          .filter(s => usMarketEnabled || !isUSStockRow(s))
          .filter(s =>
            s.symbol.toLowerCase().includes(searchQuery.toLowerCase()) ||
            s.name.toLowerCase().includes(searchQuery.toLowerCase())
          ),
      ].slice(0, 10)
    : [];


  const watchlistMap = new Map(watchlist.map(w => [w.symbol, w]));

  const userInitial = user?.email?.charAt(0).toUpperCase() || 'U';
  const avatarPresetId = getCurrentAvatarPresetId(user);
  const avatarPreset = getAvatarPreset(avatarPresetId);
  const handleProfileClick = () => {
    if (!user || isGuest) {
      promptAuth('Profile', 'Sign in to view your profile, track your progress, and manage settings.');
      return;
    }
    setSidebarOpen(true);
  };

  // First-time region/profile/notification setup is handled by <OnboardingGate>
  // mounted in App.tsx, which renders the new OnboardingFlow wizard.


  if (!isMobile) {
    return (
      <DesktopLayout>
        <div className="flex-1 flex flex-col h-full overflow-hidden">
          {/* ── Header ── */}
          <div className="flex-shrink-0 px-8 pt-6 pb-4 border-b border-border/10">
            <div className={`flex items-center w-full ${isCompactDesktop ? 'gap-3 flex-wrap' : 'gap-6'}`}>
              {/* Search */}
              <div data-tour="search" className={`relative flex-1 ${isCompactDesktop ? 'min-w-[420px] max-w-none' : 'max-w-xl'}`}>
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
                      const isUS = isUSStockRow(stock);
                      return (
                        <button key={stock.symbol} onMouseDown={() => navigate(`/stock/${stock.symbol}`)}
                          className="w-full flex items-center justify-between px-5 py-3 hover:bg-muted/20 transition-colors">
                          <div className="flex items-center gap-3 min-w-0">
                            <StockLogo symbol={stock.symbol} name={stock.name} size="md" />
                            <div className="text-left min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p className="text-[13px] font-semibold text-foreground">{displayStockSymbol(stock.symbol)}</p>
                                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-white/[0.05] text-muted-foreground/60">
                                  {isUS ? '🇺🇸 US' : '🇮🇳 NSE'}
                                </span>
                              </div>
                              <p className="text-[10px] text-muted-foreground/50 truncate">{displayStockSymbol(stock.yahoo_symbol) || stock.name}</p>
                            </div>
                          </div>
                          {live && live.price > 0 && (
                            <div className="text-right flex-shrink-0 ml-3">
                              <p className="text-xs font-mono font-semibold text-foreground">
                                {formatPrice(live.price, isUS ? 'USD' : 'INR', { decimals: 2 })}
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


              {/* Right: region + credits + profile */}
              <div className="flex items-center gap-3 flex-shrink-0 ml-auto">
                <Link data-tour="credits" to="/credits" className={`flex items-center gap-1.5 px-3 py-2 rounded-full transition-all ${
                  isLowCredits ? 'bg-warning/10 text-warning' : 'bg-primary/10 text-primary'
                }`}>
                  <Zap className="w-3.5 h-3.5" />
                  <span className="text-xs font-mono font-bold">{credits === null ? '…' : credits}</span>
                </Link>
                <DailyMissionsButton />
                <NotificationCenter />
                <button
                  type="button"
                  onClick={handleProfileClick}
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

          <MarketIndices />

          {/* ── Tabs (below NIFTY 50 header, like mobile) ── */}
          <div className="flex-shrink-0 px-8 pt-3 pb-1 flex justify-center">
            <div data-tour="home-tabs" className="inline-flex w-fit max-w-full p-1 rounded-full glass-surface border border-border/40">
              {DESKTOP_TABS.map(tab => {
                const isActive = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    onClick={() => setActiveTab(tab.key)}
                    className={getHomeTabClass(isActive, 'desktop')}
                  >
                    {isActive && (
                      <motion.div
                        layoutId="desktop-tab-pill"
                        transition={{ type: 'tween', duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
                        style={{ willChange: 'transform' }}
                        className="absolute inset-0 rounded-full bg-primary/15 ring-1 ring-primary/25 -z-10"
                      />
                    )}
                    <tab.icon className="w-4 h-4" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* ── Body: 2-column ── */}
          <div className="flex-1 min-h-0 flex gap-6 px-8 py-6 max-w-[1600px] mx-auto w-full overflow-hidden">
            {/* Left: active tab content */}
            <div className="flex-1 min-w-0 overflow-y-auto scrollbar-thin pr-2">
              {activeTab === 'explore' && <DesktopExploreTab />}
              {activeTab === 'watchlist' && <div data-tour="watchlist"><Watchlist /></div>}
              {activeTab === 'holdings' && (
                <div className="space-y-6">
                  <PortfolioSummary />
                  <button
                    type="button"
                    onClick={() => navigate('/portfolio/stocks/performance')}
                    className="flex min-h-14 w-full items-center justify-between rounded-2xl border border-border/50 bg-card/50 px-4 text-left active:scale-[0.98] transition-transform"
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="grid h-10 w-10 place-items-center rounded-2xl bg-primary/10">
                        <BarChart3 className="h-5 w-5 text-primary" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-black text-foreground">Stock Performance</span>
                        <span className="block truncate text-[10px] font-semibold text-muted-foreground/60">Stock holdings and stock SIP analytics</span>
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/50" />
                  </button>
                  <UpcomingSips market="stock" />
                  <Positions />

                </div>
              )}
            </div>

            {/* Right: Watchlist sticky panel */}
            <div className="hidden xl:block w-[320px] 2xl:w-[360px] flex-shrink-0 overflow-hidden transition-[width] duration-300 ease-out">
              <div className="sticky top-0 h-full">
                <div className="w-[320px] 2xl:w-[360px] overflow-y-auto scrollbar-thin">
                  <div data-tour="watchlist"><Watchlist /></div>
                </div>
              </div>
            </div>

          </div>
        </div>

        <MarketClosedBanner />
        <ProfileSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      </DesktopLayout>
    );
  }

  if (isPhoneLandscape) {
    return (
      <div className="flex flex-col h-[100dvh] overflow-hidden safe-area-top bg-background">
        <div className="flex-1 flex gap-1 p-1.5 min-h-0 overflow-y-auto scrollbar-thin">
          <div className="flex-1 flex flex-col gap-3">
            <PortfolioSummary />
            <TradePanel />
            <UpcomingSips market="stock" />
            <Positions />

          </div>
        </div>
        <MarketClosedBanner />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[100dvh] overflow-hidden bg-background">
      
      <div
        data-ad-safe-zone-top="stocks-home-header"
        className="flex-shrink-0 sticky top-0 z-30 glass-card-strong border-0 border-b border-border/10 pt-[max(0.5rem,env(safe-area-inset-top))]"
      >
        <div className="px-4 pb-2 pt-1">
          <div className="flex items-center justify-between mb-2.5">
            <div className="flex items-center gap-1.5">
              <BrandLogo className="h-7 w-7 rounded-lg" priority />
              <BrandWordmark className="text-base" />
            </div>
            <div className="flex items-center gap-2">
              <Link data-tour="credits" to="/credits" className={`flex items-center gap-1 px-2.5 py-1.5 rounded-full transition-all ${
                isLowCredits ? 'bg-warning/10 text-warning' : 'bg-primary/10 text-primary'
              }`}>
                <Zap className="w-3 h-3" />
                <span className="text-[11px] font-mono font-bold">{credits === null ? '…' : credits}</span>
              </Link>
              <DailyMissionsButton />
              <NotificationCenter />
              <button
                type="button"
                onClick={handleProfileClick}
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

          <MarketIndices />

          <div data-tour="search" className="relative">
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
                    const isUS = isUSStockRow(stock);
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
                              <p className="text-[13px] font-semibold text-foreground">{displayStockSymbol(stock.symbol)}</p>
                              <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-white/[0.05] text-muted-foreground/60">
                                {isUS ? '🇺🇸 US' : '🇮🇳 NSE'}
                              </span>
                            </div>
                            <p className="text-[10px] text-muted-foreground/50 truncate max-w-[180px]">{displayStockSymbol(stock.yahoo_symbol) || stock.name}</p>
                          </div>
                        </div>
                        {live && live.price > 0 && (
                          <div className="text-right flex-shrink-0">
                            <p className="text-xs font-mono font-semibold text-foreground">
                              {formatPrice(live.price, isUS ? 'USD' : 'INR', { decimals: 2 })}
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
            <div data-tour="home-tabs" className="relative inline-flex p-1 rounded-full glass-surface border border-border/40">
              {MOBILE_TABS.map(tab => {
                const isActive = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    onClick={() => setActiveTab(tab.key)}
                    className={getHomeTabClass(isActive, 'mobile')}
                  >
                    {isActive && (
                      <motion.div
                        layoutId="home-tab-pill"
                        transition={{ type: 'tween', duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
                        style={{ willChange: 'transform' }}
                        className="absolute inset-0 rounded-full bg-primary/15 ring-1 ring-primary/25 -z-10"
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

      <div data-scroll-container className="flex-1 min-h-0 overflow-y-auto">
        <div className="px-4 pt-4 pb-36 space-y-5">
          {activeTab === 'explore' && <ExploreTab />}

          {activeTab === 'watchlist' && (
            <>
              <BannerAdSlot placement="watchlist_top" />
              <div data-tour="watchlist"><Watchlist /></div>
            </>
          )}

          
          {activeTab === 'holdings' && (
            <div className="space-y-5">
              <PortfolioSummary />
              <BannerAdSlot placement="holdings_top" />
              <button
                type="button"
                onClick={() => navigate('/portfolio/stocks/performance')}
                className="flex min-h-14 w-full items-center justify-between rounded-2xl border border-border/50 bg-card/50 px-4 text-left active:scale-[0.98] transition-transform"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-2xl bg-primary/10">
                    <BarChart3 className="h-5 w-5 text-primary" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-black text-foreground">Stock Performance</span>
                    <span className="block truncate text-[10px] font-semibold text-muted-foreground/60">Stock holdings and stock SIP analytics</span>
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/50" />
              </button>
              <UpcomingSips market="stock" />
              <Positions />

              <TradeHistory />
            </div>
          )}
        </div>
      </div>

      
      <MarketClosedBanner />
      <ProfileSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
    </div>
  );
};

function DesktopExploreTab() {
  return (
    <div className="space-y-6">
      <RecentlyViewedStocks />
      <MarketInsightsSection />
      <RecommendedForYou />
      <ExploreStocks />
      
    </div>
  );
}

function ExploreTab() {
  return (
    <div className="space-y-6">
      {/* Primary banner: below the Explore/Watchlist/Holdings control, above Recently Viewed. */}
      <BannerAdSlot placement="home_primary" />
      <RecentlyViewedStocks />
      <MarketInsightsSection />
      <RecommendedForYou />
      {/* ExploreStocks renders its own per-market banner (movers_in_top /
          movers_us_top) — no extra slot here, or India shows two. */}
      <ExploreStocks />
      <TopPerformers />
    </div>
  );
}


export default Index;

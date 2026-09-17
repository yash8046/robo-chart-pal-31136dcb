import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { useShallow } from 'zustand/react/shallow';
import { bumpCounter } from '@/lib/trackCounter';
import BannerAdSlot from '@/components/ads/BannerAdSlot';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveCryptoPrices } from '@/hooks/useLivePrice';
import { useLiveMarketStore } from '@/stores/liveMarketStore';
import { Capacitor } from '@capacitor/core';
import { Link, useNavigate } from 'react-router-dom';
import { Star, Briefcase, Compass, Search, Zap, X, Bitcoin, BarChart3, ChevronRight } from 'lucide-react';
import { motion } from 'framer-motion';
import CryptoPositions from '@/components/CryptoPositions';
import UpcomingSips from '@/components/UpcomingSips';
import CryptoTradeHistory from '@/components/CryptoTradeHistory';
import CryptoTopMovers from '@/components/CryptoTopMovers';
import CryptoWatchlist from '@/components/CryptoWatchlist';
import CryptoTopPerformers from '@/components/CryptoTopPerformers';
import CryptoFavoritesStrip from '@/components/CryptoFavoritesStrip';
import DesktopLayout from '@/components/DesktopLayout';
import { CRYPTO_PAIRS, useCryptoStore } from '@/stores/cryptoStore';
import { useTradingStore } from '@/stores/tradingStore';
import { formatCompactINR as formatCompact, formatINR, formatMoneyINR, formatCashINR } from '@/lib/exchangeRate';
import { fetchAllTickers } from '@/lib/binanceApi';
import { FlaskConical, ArrowUpRight, ArrowDownRight } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import { useAuth } from '@/contexts/AuthContext';
import { useCredits } from '@/hooks/useCredits';
import ProfileSidebar from '@/components/ProfileSidebar';
import { promptAuth } from '@/lib/guestMode';
import NotificationCenter from '@/components/NotificationCenter';
import DailyMissionsButton from '@/components/DailyMissionsButton';

import AchievementIcon from '@/components/AchievementIcon';
import { getAvatarPreset } from '@/lib/gamificationEngine';
import { getCurrentAvatarPresetId } from '@/lib/currentAvatar';
import { useAndroidStatusBar } from '@/hooks/useAndroidStatusBar';
import RecentlyViewedCrypto from '@/components/RecentlyViewedCrypto';
import CryptoRecommendedForYou from '@/components/CryptoRecommendedForYou';
import { calculateAvailableCash } from '@/lib/portfolioMath';
import BrandLogo from '@/components/BrandLogo';
import BrandWordmark from '@/components/BrandWordmark';

const TABS = [
  { key: 'explore', label: 'Explore', icon: Compass },
  { key: 'watchlist', label: 'Watchlist', icon: Star },
  { key: 'holdings', label: 'Holdings', icon: Briefcase },
] as const;

const DESKTOP_TABS = TABS.filter(tab => tab.key !== 'watchlist');

const getCryptoTabClass = (isActive: boolean, size: 'desktop' | 'mobile') => `relative flex items-center ${size === 'desktop' ? 'gap-2 px-5 py-2 text-[13px]' : 'gap-1.5 px-4 py-1.5 text-[12px]'} rounded-full font-semibold whitespace-nowrap transition-colors duration-200 ease-out z-10 active:scale-[0.98] ${
  isActive
    ? 'text-primary'
    : 'text-muted-foreground hover:text-foreground'
}`;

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

function CryptoSummary() {
  useActiveCurrency();
  const { positions, trades, updatePositionPrice, limitOrders } = useCryptoStore(useShallow((s) => ({ positions: s.positions, trades: s.trades, updatePositionPrice: s.updatePositionPrice, limitOrders: s.limitOrders })));
  const { positions: stockPositions, balance, initialBalance, trades: stockTrades } = useTradingStore(useShallow((s) => ({ positions: s.positions, balance: s.balance, initialBalance: s.initialBalance, trades: s.trades })));

  const investedAmount = positions.reduce((sum, p) => sum + p.entryPrice * p.quantity, 0);
  const holdingsValue = positions.reduce((sum, p) => sum + p.currentPrice * p.quantity, 0);
  const totalPnl = holdingsValue - investedAmount;
  const returnPercent = investedAmount > 0 ? (totalPnl / investedAmount) * 100 : 0;
  const stockInvested = stockPositions.reduce((s, p) => s + p.entryPrice * p.quantity, 0);
  const totalInvestedAll = investedAmount + stockInvested;
  const availableCash = calculateAvailableCash(initialBalance, balance, [...stockTrades, ...trades], totalInvestedAll);
  // Crypto-specific locked cash: only pending buy limit orders for crypto.
  const cryptoLocked = limitOrders
    .filter((o) => o.status === 'pending' && o.side === 'buy')
    .reduce((sum, o) => sum + (o.lockedAmountInr || 0), 0);

  // Holdings prices come from the SHARED live feed (one Binance socket for the
  // whole app) instead of a second 30s ticker poll of the same pairs.
  const heldPairs = useMemo(
    () => Array.from(new Set(positions.map((p) => p.pair))),
    [positions.map((p) => p.pair).join(',')],
  );
  const livePairQuotes = useLiveCryptoPrices(heldPairs);

  useEffect(() => {
    for (const pair of heldPairs) {
      const quote = livePairQuotes[pair.toUpperCase()];
      if (quote && quote.price > 0) updatePositionPrice(pair, quote.price);
    }
  }, [heldPairs, livePairQuotes, updatePositionPrice]);

  // Fallback only: if the shared feed has no quote for a held pair (socket not
  // yet connected, or a pair the stream does not carry), fetch just those pairs
  // at the original cadence so holdings and P&L are never left stale.
  useEffect(() => {
    if (heldPairs.length === 0) return;

    let active = true;
    const fillGaps = async () => {
      const quotes = useLiveMarketStore.getState().cryptoPrices;
      const stale = heldPairs.filter((p) => {
        const q = quotes[p.toUpperCase()];
        return !q || !(q.price > 0) || Date.now() - q.ts > 60_000;
      });
      if (stale.length === 0) return;
      const tickers = await fetchAllTickers(stale);
      if (!active) return;
      stale.forEach((symbol) => {
        const ticker = tickers.get(symbol.toUpperCase());
        if (ticker) updatePositionPrice(symbol, parseFloat(ticker.lastPrice));
      });
    };

    fillGaps().catch(() => {});
    const interval = window.setInterval(() => fillGaps().catch(() => {}), 30_000);
    return () => { active = false; window.clearInterval(interval); };
  }, [heldPairs, updatePositionPrice]);


  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 px-1">
        <FlaskConical className="w-3 h-3 text-warning/60" />
        <span className="text-[9px] text-warning/70 font-medium tracking-wide uppercase">Simulation · Virtual Money</span>
      </div>

      <div className="px-1">
        <p className="text-[10px] text-muted-foreground/50 font-medium uppercase tracking-wider mb-0.5">Holdings Value</p>
        <div className="flex items-baseline gap-2">
          <span className={`font-mono text-xl font-bold tracking-tight ${totalPnl >= 0 ? 'text-foreground' : 'text-loss'}`}>
            {formatCompact(holdingsValue)}
          </span>
          <span className={`flex items-center gap-0.5 text-[11px] font-mono font-semibold ${returnPercent >= 0 ? 'text-gain' : 'text-loss'}`}>
            {returnPercent >= 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
            {returnPercent >= 0 ? '+' : ''}{returnPercent.toFixed(2)}%
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="glass-surface rounded-2xl p-3 space-y-0.5">
          <p className="text-[9px] text-muted-foreground/50 uppercase tracking-wider font-semibold">P&L</p>
          <p className={`font-mono text-sm font-bold ${totalPnl >= 0 ? 'text-gain' : 'text-loss'}`}>
            {totalPnl >= 0 ? '+' : '-'}{formatCompact(Math.abs(totalPnl))}
          </p>
        </div>
        <div className="glass-surface rounded-2xl p-3 space-y-0.5">
          <p className="text-[9px] text-muted-foreground/50 uppercase tracking-wider font-semibold leading-tight">Cash available</p>
          <p className="font-mono text-sm font-bold text-foreground/80">
            {formatCashINR(availableCash)}
          </p>
        </div>
        <div className="glass-surface rounded-2xl p-3 space-y-0.5">
          <p className="text-[9px] text-muted-foreground/50 uppercase tracking-wider font-semibold">Locked</p>
          <p className="font-mono text-sm font-bold text-warning/80">
            {formatCashINR(cryptoLocked)}
          </p>
        </div>
      </div>
    </div>
  );
}

export default function CryptoPage() {
  useAndroidStatusBar();
  const { loadExchangeRate, loadFromDB, setSelectedPair, usdToInr } = useCryptoStore(useShallow((s) => ({ loadExchangeRate: s.loadExchangeRate, loadFromDB: s.loadFromDB, setSelectedPair: s.setSelectedPair, usdToInr: s.usdToInr })));
  const isMobile = useIsMobile();
  const isLandscape = useIsLandscape();
  const isCompactDesktop = useIsCompactDesktop();
  const isPhoneLandscape = isMobile && isLandscape && typeof window !== 'undefined' && window.innerHeight < 520;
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

  const [searchTickers, setSearchTickers] = useState<Map<string, { price: number; changePercent: number }>>(new Map());
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const navigate = useNavigate();
  const { user, isGuest } = useAuth();
  const { credits } = useCredits();
  const isLowCredits = credits !== null && credits <= 4;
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

  const goToDetail = (symbol: string) => {
    setSelectedPair(symbol);
    navigate(`/crypto/${symbol}`);
  };

  const filteredPairs = searchQuery
    ? CRYPTO_PAIRS.filter(p =>
        p.label.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.baseAsset.toLowerCase().includes(searchQuery.toLowerCase())
      ).slice(0, 8)
    : [];
  const filteredPairSymbols = filteredPairs.map(p => p.symbol).join(',');

  useEffect(() => {
    if (!searchQuery || filteredPairs.length === 0) {
      setSearchTickers(new Map());
      return;
    }

    let active = true;
    fetchAllTickers(filteredPairs.map(p => p.symbol)).then((tickerMap) => {
      if (!active) return;
      const next = new Map<string, { price: number; changePercent: number }>();
      filteredPairs.forEach((pair) => {
        const ticker = tickerMap.get(pair.symbol.toUpperCase());
        if (ticker) {
          next.set(pair.symbol, {
            price: parseFloat(ticker.lastPrice) * usdToInr,
            changePercent: parseFloat(ticker.priceChangePercent),
          });
        }
      });
      setSearchTickers(next);
    }).catch(() => {});

    return () => { active = false; };
  }, [filteredPairSymbols, searchQuery, usdToInr]);

  useEffect(() => {
    loadExchangeRate();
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

  // Phone landscape: compact holdings-only trading view
  if (isPhoneLandscape) {
    return (
      <div className="flex flex-col h-[100dvh] overflow-hidden safe-area-top bg-background">
        <div className="flex-1 flex gap-3 p-3 min-h-0 overflow-y-auto scrollbar-thin">
          <div className="flex-1 flex flex-col gap-4 min-h-0">
            <CryptoSummary />
            <UpcomingSips market="crypto" />
            <CryptoPositions />
            <CryptoTradeHistory />
          </div>
        </div>
      </div>
    );
  }

  // Mobile portrait: tabbed layout (matches stocks page)
  if (isMobile) {
    return (
      <div className="flex flex-col h-[100dvh] overflow-hidden bg-background">
        <div
          data-ad-safe-zone-top="crypto-home-header"
          className="flex-shrink-0 sticky top-0 z-30 glass-card-strong border-0 border-b border-border/10 pt-[max(0.5rem,env(safe-area-inset-top))]"
        >
          <div className="px-4 pb-2 pt-1">
            {/* Brand row */}
            <div className="flex items-center justify-between mb-2.5">
              <div className="flex items-center gap-1.5">
                <BrandLogo className="h-7 w-7 rounded-lg" priority />
                <BrandWordmark className="text-base" />
              </div>
              <div className="flex items-center gap-2">
                <Link
                  to="/credits"
                  className={`flex items-center gap-1 px-2.5 py-1.5 rounded-full transition-all ${
                    isLowCredits ? 'bg-warning/10 text-warning' : 'bg-primary/10 text-primary'
                  }`}
                >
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

            {/* Glass search */}
            <div className="relative">
              <div className={`flex items-center gap-2.5 glass-surface rounded-2xl px-4 py-3 transition-all ${
                searchFocused ? 'border-primary/30 bg-card/60 shadow-[0_0_12px_hsl(172_66%_50%/0.08)]' : ''
              }`}>
                <Search className="w-4 h-4 text-muted-foreground/40 flex-shrink-0" />
                <input
                  type="text"
                  placeholder="Search pairs (e.g. BTC, SOL)"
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
                <div className="absolute top-full left-0 right-0 mt-1 glass-card-strong rounded-2xl shadow-2xl shadow-black/40 z-50 max-h-[300px] overflow-y-auto">
                  {filteredPairs.length > 0 ? (
                    filteredPairs.map(p => {
                      const ticker = searchTickers.get(p.symbol);
                      const positive = (ticker?.changePercent ?? 0) >= 0;
                      return (
                        <button
                          key={p.symbol}
                          onMouseDown={() => goToDetail(p.symbol)}
                          className="w-full flex items-center justify-between gap-3 px-4 py-3 hover:bg-muted/20 transition-colors"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-warning/10 border border-border/40">
                              <span className="text-[9px] font-bold text-foreground/85">{p.baseAsset.slice(0, 3)}</span>
                            </div>
                            <div className="min-w-0 text-left">
                              <p className="truncate text-sm font-semibold text-foreground">{p.label}</p>
                              <p className="text-[10px] text-muted-foreground/50">{p.baseAsset}</p>
                            </div>
                          </div>
                          {ticker && (
                            <div className="flex-shrink-0 text-right">
                              <p className="text-xs font-mono font-semibold text-foreground">{formatINR(ticker.price)}</p>
                              <p className={`text-[10px] font-mono ${positive ? 'text-gain' : 'text-loss'}`}>
                                {positive ? '+' : ''}{ticker.changePercent.toFixed(2)}%
                              </p>
                            </div>
                          )}
                        </button>
                      );
                    })
                  ) : (
                    <div className="px-4 py-6 text-center text-sm text-muted-foreground/40">
                      No pairs found.
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Sliding pill tabs */}
            <div className="mt-3 pb-0.5">
              <div className="relative inline-flex p-1 rounded-full glass-surface border border-border/40">
                {TABS.map(tab => {
                  const isActive = activeTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      onClick={() => setActiveTab(tab.key)}
                      className={getCryptoTabClass(isActive, 'mobile')}
                    >
                      {isActive && (
                        <motion.div
                          layoutId="crypto-tab-pill"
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

        <div className="flex-1 overflow-y-auto scrollbar-thin pb-36">
          <div className="px-4 pt-4 space-y-5">
            {activeTab === 'explore' && (
              <>
                {/* Banner below the crypto header/tabs, before the asset lists. */}
                <BannerAdSlot placement="crypto_top" />
                <RecentlyViewedCrypto onSelect={goToDetail} />
                <CryptoRecommendedForYou onSelect={goToDetail} />
                <CryptoFavoritesStrip onSelect={goToDetail} />
                <CryptoTopMovers onSelect={goToDetail} />
                <CryptoTopPerformers onSelect={goToDetail} />
              </>
            )}
            {activeTab === 'watchlist' && (
              <>
                <BannerAdSlot placement="crypto_watchlist_top" />
                <CryptoWatchlist onSelect={goToDetail} />
              </>
            )}
            {activeTab === 'holdings' && (
              <div className="space-y-5">
                <CryptoSummary />
                <BannerAdSlot placement="crypto_holdings_top" />
                <button
                  type="button"
                  onClick={() => navigate('/portfolio/crypto/performance')}
                  className="flex min-h-14 w-full items-center justify-between rounded-2xl border border-border/50 bg-card/50 px-4 text-left active:scale-[0.98] transition-transform"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="grid h-10 w-10 place-items-center rounded-2xl bg-primary/10">
                      <BarChart3 className="h-5 w-5 text-primary" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-black text-foreground">Crypto Performance</span>
                      <span className="block truncate text-[10px] font-semibold text-muted-foreground/60">Crypto holdings and crypto SIP analytics</span>
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/50" />
                </button>
                <UpcomingSips market="crypto" />
                <CryptoPositions />
                <CryptoTradeHistory />
              </div>
            )}
          </div>
        </div>

        <ProfileSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      </div>
    );
  }

  // Desktop: professional 3-column layout
  return (
    <DesktopLayout>
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* ── Header: search + right cluster ── */}
        <div className="flex-shrink-0 px-8 pt-6 pb-4 border-b border-border/10">
          <div className={`flex items-center w-full ${isCompactDesktop ? 'gap-3 flex-wrap' : 'gap-6'}`}>
            <div className={`relative flex-1 ${isCompactDesktop ? 'min-w-[420px] max-w-none' : 'max-w-xl'}`}>
              <div className={`flex items-center gap-3 glass-surface rounded-2xl px-5 py-3 transition-all ${
                searchFocused ? 'border-primary/30 bg-card/60 shadow-[0_0_16px_hsl(172_66%_50%/0.1)]' : ''
              }`}>
                <Search className="w-5 h-5 text-muted-foreground/40 flex-shrink-0" />
                <input type="text" placeholder="Search pairs (e.g. BTC, SOL)" value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setTimeout(() => setSearchFocused(false), 200)}
                  className="bg-transparent text-sm text-foreground placeholder:text-muted-foreground/30 outline-none flex-1" />
                {searchQuery && <button onClick={() => setSearchQuery('')} className="p-0.5"><X className="w-4 h-4 text-muted-foreground/40" /></button>}
              </div>
              {searchFocused && searchQuery && filteredPairs.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1.5 glass-card-strong rounded-2xl shadow-2xl shadow-black/40 z-50 max-h-[360px] overflow-y-auto">
                  {filteredPairs.map(p => {
                    const ticker = searchTickers.get(p.symbol);
                    const positive = (ticker?.changePercent ?? 0) >= 0;
                    return (
                      <button key={p.symbol} onMouseDown={() => goToDetail(p.symbol)}
                        className="w-full flex items-center justify-between gap-3 px-5 py-3 hover:bg-muted/20 transition-colors text-left">
                        <div className="min-w-0">
                          <span className="text-sm font-semibold text-foreground">{p.label}</span>
                          <span className="ml-2 text-[10px] text-muted-foreground/50">{p.baseAsset}</span>
                        </div>
                        {ticker && (
                          <div className="flex-shrink-0 text-right">
                            <p className="text-xs font-mono font-semibold text-foreground">{formatINR(ticker.price)}</p>
                            <p className={`text-[10px] font-mono ${positive ? 'text-gain' : 'text-loss'}`}>
                              {positive ? '+' : ''}{ticker.changePercent.toFixed(2)}%
                            </p>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="flex items-center gap-3 flex-shrink-0 ml-auto">
              <Link to="/credits" className={`flex items-center gap-1.5 px-3 py-2 rounded-full transition-all ${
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
                  <AchievementIcon name={avatarPreset.icon} className="w-4 h-4 text-primary" />
                </div>
                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-gain border-2 border-background shadow-[0_0_6px_hsl(142_71%_45%/0.4)]" />
              </button>
            </div>
          </div>
        </div>

        {/* ── Tabs (centered, below header — matches stock page) ── */}
        <div className="flex-shrink-0 px-8 pt-3 pb-1 flex justify-center">
          <div className="inline-flex w-fit max-w-full p-1 rounded-full glass-surface border border-border/40">
            {(isCompactDesktop ? TABS : DESKTOP_TABS).map(tab => {
              const isActive = activeTab === tab.key;
              return (
                <button key={tab.key} onClick={() => setActiveTab(tab.key)}
                  className={getCryptoTabClass(isActive, 'desktop')}>
                  {isActive && (
                    <motion.div
                      layoutId="crypto-desktop-tab-pill"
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


        {/* Main content */}
        <div className="flex-1 flex gap-6 px-8 py-6 max-w-[1600px] mx-auto w-full min-h-0 overflow-hidden">

          {activeTab === 'explore' && (
            <div className="flex-1 overflow-y-auto scrollbar-thin space-y-5">
              <RecentlyViewedCrypto onSelect={goToDetail} />
              <CryptoRecommendedForYou onSelect={goToDetail} />
              <CryptoFavoritesStrip onSelect={goToDetail} />
              <CryptoTopMovers onSelect={goToDetail} />
              <CryptoTopPerformers onSelect={goToDetail} />
            </div>
          )}
          {activeTab === 'holdings' && (
            <div className="flex-1 overflow-y-auto scrollbar-thin space-y-4">
              <CryptoSummary />
              <button
                type="button"
                onClick={() => navigate('/portfolio/crypto/performance')}
                className="flex min-h-14 w-full items-center justify-between rounded-2xl border border-border/50 bg-card/50 px-4 text-left active:scale-[0.98] transition-transform"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-2xl bg-primary/10">
                    <BarChart3 className="h-5 w-5 text-primary" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-black text-foreground">Crypto Performance</span>
                    <span className="block truncate text-[10px] font-semibold text-muted-foreground/60">Crypto holdings and crypto SIP analytics</span>
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/50" />
              </button>
              <UpcomingSips market="crypto" />
              <CryptoPositions />
              <CryptoTradeHistory />
            </div>
          )}
          {isCompactDesktop && activeTab === 'watchlist' && (
            <div className="flex-1 overflow-y-auto scrollbar-thin">
              <CryptoWatchlist onSelect={goToDetail} />
            </div>
          )}
          <div className="hidden xl:block w-[300px] flex-shrink-0 overflow-hidden transition-[width] duration-300 ease-out">
            <div className="w-[300px] overflow-y-auto scrollbar-thin">
              <CryptoWatchlist onSelect={goToDetail} />
            </div>
          </div>
        </div>
      </div>
      <ProfileSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
    </DesktopLayout>
  );
}

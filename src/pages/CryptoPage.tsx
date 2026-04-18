import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Link, useNavigate } from 'react-router-dom';
import { Star, Briefcase, Compass, Search, Zap, X, Bitcoin } from 'lucide-react';
import { motion } from 'framer-motion';
import TopBar from '@/components/TopBar';
import CryptoPositions from '@/components/CryptoPositions';
import CryptoTradeHistory from '@/components/CryptoTradeHistory';
import CryptoTopMovers from '@/components/CryptoTopMovers';
import CryptoWatchlist from '@/components/CryptoWatchlist';
import { CRYPTO_PAIRS, useCryptoStore } from '@/stores/cryptoStore';
import { formatINR } from '@/lib/exchangeRate';
import { FlaskConical, ArrowUpRight, ArrowDownRight } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import { useAuth } from '@/contexts/AuthContext';
import { useCredits } from '@/hooks/useCredits';
import ProfileSidebar from '@/components/ProfileSidebar';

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

function CryptoSummary() {
  const { balance, initialBalance, positions, trades } = useCryptoStore();

  const unrealizedPnl = positions.reduce((sum, p) => sum + (p.currentPrice - p.entryPrice) * p.quantity, 0);
  const realizedPnl = trades.reduce((sum, t) => sum + (t.pnl || 0), 0);
  const totalPnl = unrealizedPnl + realizedPnl;
  const totalValue = balance + positions.reduce((sum, p) => sum + p.currentPrice * p.quantity, 0);
  const returnPercent = ((totalValue - initialBalance) / initialBalance) * 100;

  function formatCompact(val: number) {
    const abs = Math.abs(val);
    const sign = val < 0 ? '-' : '';
    if (abs >= 10000000) return `${sign}₹${(abs / 10000000).toFixed(2)}Cr`;
    if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(2)}L`;
    if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(1)}K`;
    return formatINR(val);
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 px-1">
        <FlaskConical className="w-3 h-3 text-warning/60" />
        <span className="text-[9px] text-warning/70 font-medium tracking-wide uppercase">Simulation · Virtual Money</span>
      </div>

      <div className="px-1">
        <p className="text-[10px] text-muted-foreground/50 font-medium uppercase tracking-wider mb-0.5">Portfolio</p>
        <div className="flex items-baseline gap-2">
          <span className={`font-mono text-xl font-bold tracking-tight ${totalValue >= initialBalance ? 'text-foreground' : 'text-loss'}`}>
            {formatCompact(totalValue)}
          </span>
          <span className={`flex items-center gap-0.5 text-[11px] font-mono font-semibold ${returnPercent >= 0 ? 'text-gain' : 'text-loss'}`}>
            {returnPercent >= 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
            {returnPercent >= 0 ? '+' : ''}{returnPercent.toFixed(2)}%
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-2xl bg-card/40 p-3 space-y-0.5">
          <p className="text-[9px] text-muted-foreground/40 uppercase tracking-wider">P&L</p>
          <p className={`font-mono text-sm font-bold ${totalPnl >= 0 ? 'text-gain' : 'text-loss'}`}>
            {totalPnl >= 0 ? '+' : ''}{formatCompact(Math.abs(totalPnl))}
          </p>
        </div>
        <div className="rounded-2xl bg-card/40 p-3 space-y-0.5">
          <p className="text-[9px] text-muted-foreground/40 uppercase tracking-wider">Cash</p>
          <p className="font-mono text-sm font-bold text-foreground/80">
            {formatCompact(balance)}
          </p>
        </div>
      </div>
    </div>
  );
}

export default function CryptoPage() {
  const { loadExchangeRate, loadFromDB, setSelectedPair } = useCryptoStore();
  const isMobile = useIsMobile();
  const isLandscape = useIsLandscape();
  const [activeTab, setActiveTab] = useState<TabKey>('explore');
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const navigate = useNavigate();
  const { user } = useAuth();
  const { credits } = useCredits();
  const isLowCredits = credits !== null && credits <= 4;
  const userInitial = user?.email?.charAt(0).toUpperCase() || 'U';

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

  // Landscape mobile: holdings only
  if (isMobile && isLandscape) {
    return (
      <div className="flex flex-col h-[100dvh] overflow-hidden safe-area-top bg-background">
        <div className="flex-1 flex gap-3 p-3 min-h-0 overflow-y-auto scrollbar-thin">
          <div className="flex-1 flex flex-col gap-4 min-h-0">
            <CryptoSummary />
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
        <div className="flex-shrink-0 sticky top-0 z-30">
          <TopBar />
        </div>

        <div className="flex-shrink-0 px-4 pt-3 pb-2 glass-card-strong border-0 border-b border-border/10">
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-thin">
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

        <div className="flex-1 overflow-y-auto scrollbar-thin pb-24">
          <div className="p-4 space-y-5">
            {activeTab === 'explore' && (
              <CryptoTopMovers onSelect={goToDetail} />
            )}
            {activeTab === 'watchlist' && (
              <CryptoWatchlist onSelect={goToDetail} />
            )}
            {activeTab === 'holdings' && (
              <div className="space-y-5">
                <CryptoSummary />
                <CryptoPositions />
                <CryptoTradeHistory />
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Desktop: tabbed layout
  return (
    <div className="flex flex-col h-screen overflow-hidden bg-background">
      <TopBar />
      <div className="flex-1 flex flex-col gap-3 p-3 overflow-hidden">
        <CryptoSummary />
        <div className="flex items-center gap-1.5">
          {TABS.map(tab => {
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-[12px] font-semibold transition-all duration-200 ${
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
        <div className="flex-1 flex gap-3 min-h-0 overflow-hidden">
          <div className="flex-1 overflow-y-auto scrollbar-thin">
            {activeTab === 'explore' && (
              <CryptoTopMovers onSelect={goToDetail} />
            )}
            {activeTab === 'watchlist' && (
              <CryptoWatchlist onSelect={goToDetail} />
            )}
            {activeTab === 'holdings' && (
              <div className="grid grid-cols-2 gap-3">
                <CryptoPositions />
                <CryptoTradeHistory />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

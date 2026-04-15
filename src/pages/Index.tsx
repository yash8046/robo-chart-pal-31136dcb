import { useEffect, useState, useCallback } from 'react';
import { Capacitor } from '@capacitor/core';
import TopBar from '@/components/TopBar';
import TradingChart from '@/components/TradingChart';
import Watchlist from '@/components/Watchlist';
import PortfolioSummary from '@/components/PortfolioSummary';
import TradePanel from '@/components/TradePanel';
import Positions from '@/components/Positions';
import TradeHistory from '@/components/TradeHistory';
import AISignals from '@/components/AISignals';
import TopPerformers from '@/components/TopPerformers';
import ExploreStocks from '@/components/ExploreStocks';
import MarketRegionToggle from '@/components/MarketRegionToggle';
import PullToRefresh from '@/components/PullToRefresh';
import { useTradingStore } from '@/stores/tradingStore';
import { useIsMobile } from '@/hooks/use-mobile';
import GuidedTour from '@/components/GuidedTour';
import { ChevronDown, ChevronUp, Briefcase, Clock } from 'lucide-react';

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

function CollapsibleSection({ title, icon: Icon, count, defaultOpen = false, children }: {
  title: string; icon?: any; count?: number; defaultOpen?: boolean; children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div>
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-1 py-2 active:opacity-70 transition-opacity"
        style={{ minHeight: 44 }}
      >
        <div className="flex items-center gap-1.5">
          {Icon && <Icon className="w-3.5 h-3.5 text-muted-foreground/40" />}
          <span className="text-[12px] font-semibold text-foreground/80">{title}</span>
          {count !== undefined && count > 0 && (
            <span className="text-[9px] text-muted-foreground/40 font-mono">{count}</span>
          )}
        </div>
        {open ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground/30" /> : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground/30" />}
      </button>
      {open && <div>{children}</div>}
    </div>
  );
}

const Index = () => {
  const { loadFromDB, positions, trades, loadUserWatchlist } = useTradingStore();
  const isMobile = useIsMobile();
  const isLandscape = useIsLandscape();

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
    await Promise.all([
      refreshExplore?.(),
      loadUserWatchlist(),
    ]);
  }, [loadUserWatchlist]);

  // Mobile landscape
  if (isMobile && isLandscape) {
    return (
      <div className="flex flex-col h-[100dvh] overflow-hidden safe-area-top bg-background">
        <div className="flex-1 flex gap-1 p-1.5 min-h-0 overflow-y-auto scrollbar-thin">
          <div className="flex-1 flex flex-col gap-3">
            <div data-tour="portfolio"><PortfolioSummary /></div>
            <div data-tour="trade-panel"><TradePanel /></div>
            <div data-tour="ai-signals"><AISignals /></div>
            <CollapsibleSection title="Positions" icon={Briefcase} count={positions.length} defaultOpen={false}>
              <Positions />
            </CollapsibleSection>
            <CollapsibleSection title="History" icon={Clock} count={trades.length} defaultOpen={false}>
              <TradeHistory />
            </CollapsibleSection>
          </div>
        </div>
        <GuidedTour />
      </div>
    );
  }

  // Mobile portrait
  if (isMobile) {
    return (
      <div className="flex flex-col h-[100dvh] overflow-hidden bg-background">
        <div className="flex-shrink-0 sticky top-0 z-30">
          <TopBar />
        </div>
        <PullToRefresh onRefresh={handleRefresh} className="flex-1">
          <div className="p-4 space-y-5 pb-36">
            <div data-tour="portfolio"><PortfolioSummary /></div>
            
            <div className="flex items-center justify-between">
              <span className="text-[10px] text-muted-foreground/40 font-mono uppercase tracking-wider">Market</span>
              <MarketRegionToggle />
            </div>
            
            <ExploreStocks />
            <TopPerformers />
            
            <div className="h-[220px] rounded-2xl overflow-hidden" data-tour="chart">
              <TradingChart minimal />
            </div>
            
            <div data-tour="trade-panel"><TradePanel /></div>
            <div data-tour="ai-signals"><AISignals /></div>
            <div data-tour="watchlist"><Watchlist /></div>
            
            <CollapsibleSection title="Positions" icon={Briefcase} count={positions.length} defaultOpen={true}>
              <Positions />
            </CollapsibleSection>
            <CollapsibleSection title="Trade History" icon={Clock} count={trades.length} defaultOpen={false}>
              <TradeHistory />
            </CollapsibleSection>
          </div>
        </PullToRefresh>
        <GuidedTour />
      </div>
    );
  }

  // Desktop
  return (
    <div className="flex flex-col h-[100dvh] overflow-hidden bg-background">
      <TopBar />
      <div className="flex-1 flex flex-col gap-3 p-3 overflow-hidden">
        <div className="flex items-center gap-3">
          <div className="flex-1" data-tour="portfolio"><PortfolioSummary /></div>
          <MarketRegionToggle />
        </div>
        <div className="flex-1 flex gap-3 min-h-0">
          <div className="w-64 flex-shrink-0" data-tour="watchlist">
            <Watchlist />
          </div>
          <div className="flex-1 flex flex-col gap-3 min-w-0">
            <div className="flex-1 min-h-0 rounded-2xl overflow-hidden" data-tour="chart">
              <TradingChart minimal />
            </div>
            <div className="grid grid-cols-2 gap-3 flex-shrink-0" style={{ maxHeight: '180px' }}>
              <div className="rounded-2xl bg-card/40 overflow-hidden">
                <Positions />
              </div>
              <div className="rounded-2xl bg-card/40 overflow-hidden">
                <TradeHistory />
              </div>
            </div>
          </div>
          <div className="w-72 flex-shrink-0 flex flex-col gap-3 min-h-0 overflow-y-auto scrollbar-thin">
            <div className="flex-shrink-0" data-tour="trade-panel">
              <TradePanel />
            </div>
            <div className="flex-shrink-0" data-tour="ai-signals">
              <AISignals />
            </div>
          </div>
        </div>
      </div>
      <GuidedTour />
    </div>
  );
};

export default Index;
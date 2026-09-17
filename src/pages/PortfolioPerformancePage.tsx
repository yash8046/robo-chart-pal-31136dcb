import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ArrowLeft, BarChart3, RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import DesktopLayout from '@/components/DesktopLayout';
import TopBar from '@/components/TopBar';
import PortfolioPerformanceSection from '@/components/PortfolioPerformanceSection';
import BannerAdSlot from '@/components/ads/BannerAdSlot';
import { useAuth } from '@/contexts/AuthContext';
import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore } from '@/stores/cryptoStore';
import { useSipHoldingsLive } from '@/hooks/useSipLivePrices';

export default function PortfolioPerformancePage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { positions, loadFromDB: loadStockDB } = useTradingStore(useShallow((s) => ({ positions: s.positions, loadFromDB: s.loadFromDB })));
  const { positions: cryptoPositions, loadFromDB: loadCryptoDB } = useCryptoStore(useShallow((s) => ({ positions: s.positions, loadFromDB: s.loadFromDB })));
  const { holdings: sipHoldings, totals: sipTotals, isLoading } = useSipHoldingsLive();

  useEffect(() => {
    loadStockDB();
    loadCryptoDB();
  }, [user, loadStockDB, loadCryptoDB]);

  const stockInvested = positions.reduce((sum, pos) => sum + pos.entryPrice * pos.quantity, 0);
  const stockCurrent = positions.reduce((sum, pos) => sum + pos.currentPrice * pos.quantity, 0);
  const cryptoInvested = cryptoPositions.reduce((sum, pos) => sum + pos.entryPrice * pos.quantity, 0);
  const cryptoCurrent = cryptoPositions.reduce((sum, pos) => sum + pos.currentPrice * pos.quantity, 0);
  const totalInvested = stockInvested + cryptoInvested + sipTotals.invested;
  const totalPortfolio = stockCurrent + cryptoCurrent + sipTotals.currentValue;
  const hasHoldings = positions.length > 0 || cryptoPositions.length > 0 || sipHoldings.length > 0;

  return (
    <DesktopLayout>
      <div className="flex h-[100dvh] flex-col overflow-hidden bg-background">
        <div className="md:hidden"><TopBar /></div>

        <div className="flex items-center justify-between border-b border-border/40 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <button
              onClick={() => navigate(-1)}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-card/60 text-muted-foreground active:scale-95"
              aria-label="Back"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-wider text-primary">Portfolio</p>
              <h1 className="truncate text-lg font-black text-foreground">Performance Analytics</h1>
            </div>
          </div>
          <span className="grid h-10 w-10 place-items-center rounded-2xl bg-primary/10">
            <BarChart3 className="h-5 w-5 text-primary" />
          </span>
        </div>

        <main className="flex-1 overflow-y-auto px-4 py-5 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))]">
          <BannerAdSlot placement="portfolio_performance_top" />
          <PortfolioPerformanceSection
            title="Portfolio Performance"
            subtitle="Stocks, crypto and SIP holdings combined"
            currentValue={totalPortfolio}
            investedAmount={totalInvested}
            loading={isLoading}
            empty={!hasHoldings}
            mode="portfolio"
            seed="portfolio-overview"
            breakdown={[
              { label: 'Stock Trades', invested: stockInvested, current: stockCurrent },
              { label: 'Crypto Trades', invested: cryptoInvested, current: cryptoCurrent },
              { label: 'SIP Holdings', invested: sipTotals.invested, current: sipTotals.currentValue },
            ]}
          />

          <div className="mt-4 rounded-2xl border border-border/50 bg-card/40 p-3 text-[11px] font-semibold text-muted-foreground">
            <div className="mb-1 flex items-center gap-2 text-foreground">
              <RefreshCw className="h-3.5 w-3.5 text-primary" />
              Update behavior
            </div>
            Stocks refresh during market sessions, while crypto values continue updating because crypto trades 24/7.
          </div>
        </main>
      </div>
    </DesktopLayout>
  );
}

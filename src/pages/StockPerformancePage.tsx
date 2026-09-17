import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ArrowLeft, BarChart3, RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import DesktopLayout from '@/components/DesktopLayout';
import TopBar from '@/components/TopBar';
import PortfolioPerformanceSection from '@/components/PortfolioPerformanceSection';
import { useAuth } from '@/contexts/AuthContext';
import { useTradingStore } from '@/stores/tradingStore';
import { useSipHoldingsLive } from '@/hooks/useSipLivePrices';

export default function StockPerformancePage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { positions, loadFromDB } = useTradingStore(useShallow((s) => ({ positions: s.positions, loadFromDB: s.loadFromDB })));
  const { holdings: sipHoldings, isLoading } = useSipHoldingsLive();

  useEffect(() => {
    loadFromDB();
  }, [user, loadFromDB]);

  const stockSipHoldings = sipHoldings.filter((holding) => holding.asset_type !== 'crypto');
  const stockInvested = positions.reduce((sum, pos) => sum + pos.entryPrice * pos.quantity, 0);
  const stockCurrent = positions.reduce((sum, pos) => sum + pos.currentPrice * pos.quantity, 0);
  const sipInvested = stockSipHoldings.reduce((sum, holding) => sum + holding.total_invested, 0);
  const sipCurrent = stockSipHoldings.reduce((sum, holding) => sum + holding.currentValue, 0);
  const totalInvested = stockInvested + sipInvested;
  const totalCurrent = stockCurrent + sipCurrent;
  const hasHoldings = positions.length > 0 || stockSipHoldings.length > 0;

  return (
    <DesktopLayout>
      <div className="flex h-[100dvh] flex-col overflow-hidden bg-background">
        <div className="md:hidden"><TopBar /></div>

        <div className="flex items-center justify-between border-b border-border/40 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <button onClick={() => navigate(-1)} className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-card/60 text-muted-foreground active:scale-95" aria-label="Back">
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-wider text-primary">Stocks</p>
              <h1 className="truncate text-lg font-black text-foreground">Performance Analytics</h1>
            </div>
          </div>
          <span className="grid h-10 w-10 place-items-center rounded-2xl bg-primary/10">
            <BarChart3 className="h-5 w-5 text-primary" />
          </span>
        </div>

        <main className="flex-1 overflow-y-auto px-4 py-5 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))]">
          <PortfolioPerformanceSection
            title="Stock Performance"
            subtitle="All stock positions and stock SIP holdings combined"
            currentValue={totalCurrent}
            investedAmount={totalInvested}
            loading={isLoading}
            empty={!hasHoldings}
            emptyText="No active stock holdings yet. Start a simulated stock trade or SIP to see performance."
            mode="stock"
            seed="stock-performance"
            breakdown={[
              { label: 'Direct Trades', invested: stockInvested, current: stockCurrent },
              { label: 'SIP Holdings', invested: sipInvested, current: sipCurrent },
            ]}
          />

          <div className="mt-4 rounded-2xl border border-border/50 bg-card/40 p-3 text-[11px] font-semibold text-muted-foreground">
            <div className="mb-1 flex items-center gap-2 text-foreground">
              <RefreshCw className="h-3.5 w-3.5 text-primary" />
              Update behavior
            </div>
            Stock values refresh during market sessions and SIP holdings use the latest available market price.
          </div>
        </main>
      </div>
    </DesktopLayout>
  );
}
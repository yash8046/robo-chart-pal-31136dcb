import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import BannerAdSlot from '@/components/ads/BannerAdSlot';
import { ArrowLeft, BarChart3, RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import DesktopLayout from '@/components/DesktopLayout';
import TopBar from '@/components/TopBar';
import PortfolioPerformanceSection from '@/components/PortfolioPerformanceSection';
import { useAuth } from '@/contexts/AuthContext';
import { useCryptoStore } from '@/stores/cryptoStore';
import { useSipHoldingsLive } from '@/hooks/useSipLivePrices';

export default function CryptoPerformancePage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { positions, loadFromDB, loadExchangeRate } = useCryptoStore(useShallow((s) => ({ positions: s.positions, loadFromDB: s.loadFromDB, loadExchangeRate: s.loadExchangeRate })));
  const { holdings: sipHoldings, isLoading } = useSipHoldingsLive();

  useEffect(() => {
    loadFromDB();
    loadExchangeRate();
  }, [user, loadFromDB, loadExchangeRate]);

  const cryptoSipHoldings = sipHoldings.filter((holding) => holding.asset_type === 'crypto');
  const cryptoInvested = positions.reduce((sum, pos) => sum + pos.entryPrice * pos.quantity, 0);
  const cryptoCurrent = positions.reduce((sum, pos) => sum + pos.currentPrice * pos.quantity, 0);
  const sipInvested = cryptoSipHoldings.reduce((sum, holding) => sum + holding.total_invested, 0);
  const sipCurrent = cryptoSipHoldings.reduce((sum, holding) => sum + holding.currentValue, 0);
  const totalInvested = cryptoInvested + sipInvested;
  const totalCurrent = cryptoCurrent + sipCurrent;
  const hasHoldings = positions.length > 0 || cryptoSipHoldings.length > 0;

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
              <p className="text-[10px] font-black uppercase tracking-wider text-primary">Crypto</p>
              <h1 className="truncate text-lg font-black text-foreground">Performance Analytics</h1>
            </div>
          </div>
          <span className="grid h-10 w-10 place-items-center rounded-2xl bg-primary/10">
            <BarChart3 className="h-5 w-5 text-primary" />
          </span>
        </div>

        <main className="flex-1 overflow-y-auto px-4 py-5 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))]">
          <BannerAdSlot placement="crypto_performance_top" />
          <PortfolioPerformanceSection
            title="Crypto Performance"
            subtitle="All crypto positions and crypto SIP holdings combined"
            currentValue={totalCurrent}
            investedAmount={totalInvested}
            loading={isLoading}
            empty={!hasHoldings}
            emptyText="No active crypto holdings yet. Start a simulated crypto trade or SIP to see performance."
            mode="crypto"
            seed="crypto-performance"
            breakdown={[
              { label: 'Direct Trades', invested: cryptoInvested, current: cryptoCurrent },
              { label: 'SIP Holdings', invested: sipInvested, current: sipCurrent },
            ]}
          />

          <div className="mt-4 rounded-2xl border border-border/50 bg-card/40 p-3 text-[11px] font-semibold text-muted-foreground">
            <div className="mb-1 flex items-center gap-2 text-foreground">
              <RefreshCw className="h-3.5 w-3.5 text-primary" />
              Update behavior
            </div>
            Crypto values update from live market pricing because crypto trades 24/7.
          </div>
        </main>
      </div>
    </DesktopLayout>
  );
}
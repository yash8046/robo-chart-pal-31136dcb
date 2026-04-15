import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import TopBar from '@/components/TopBar';
import CryptoChart from '@/components/CryptoChart';
import CryptoTradePanel from '@/components/CryptoTradePanel';
import CryptoPositions from '@/components/CryptoPositions';
import CryptoTradeHistory from '@/components/CryptoTradeHistory';
import CryptoAISignals from '@/components/CryptoAISignals';
import CryptoTopMovers from '@/components/CryptoTopMovers';
import { useCryptoStore } from '@/stores/cryptoStore';
import { formatINR } from '@/lib/exchangeRate';
import { DollarSign, TrendingUp, TrendingDown, BarChart3, ChevronDown, ChevronUp } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';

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

function CollapsibleSection({ title, count, defaultOpen = false, children }: {
  title: string; count?: number; defaultOpen?: boolean; children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="bg-card rounded-lg border border-border overflow-hidden">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-3 py-2 bg-panel-header border-b border-border active:bg-accent/50 transition-colors"
        style={{ minHeight: 40 }}
      >
        <span className="text-xs font-semibold text-foreground">{title}</span>
        <div className="flex items-center gap-1.5">
          {count !== undefined && (
            <span className="text-[10px] text-muted-foreground">{count}</span>
          )}
          {open ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" /> : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />}
        </div>
      </button>
      {open && <div className="max-h-40 overflow-y-auto scrollbar-thin">{children}</div>}
    </div>
  );
}

function CryptoSummary() {
  const { balance, initialBalance, positions, trades } = useCryptoStore();

  const investedValue = positions.reduce((s, p) => s + p.entryPrice * p.quantity, 0);
  const currentValue = positions.reduce((s, p) => s + p.currentPrice * p.quantity, 0);
  const unrealizedPnl = currentValue - investedValue;
  const realizedPnl = trades.reduce((s, t) => s + (t.pnl || 0), 0);
  const totalPnl = unrealizedPnl + realizedPnl;
  const portfolioValue = balance + currentValue;
  const returnPct = ((portfolioValue - initialBalance) / initialBalance) * 100;

  function formatCompact(val: number) {
    const abs = Math.abs(val);
    const sign = val < 0 ? '-' : '';
    if (abs >= 10000000) return `${sign}₹${(abs / 10000000).toFixed(2)}Cr`;
    if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(2)}L`;
    if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(1)}K`;
    return formatINR(val);
  }

  return (
    <div className="space-y-3">
      {/* Hero Portfolio Value */}
      <div className="rounded-2xl bg-card/50 p-4">
        <p className="text-[11px] text-muted-foreground/50 uppercase tracking-wider">Sim Portfolio</p>
        <div className="flex items-baseline gap-2 mt-1">
          <p className="font-mono text-[28px] font-bold text-foreground">{formatCompact(portfolioValue)}</p>
          <span className={`text-sm font-medium ${returnPct >= 0 ? 'text-gain' : 'text-loss'}`}>
            {returnPct >= 0 ? '+' : ''}{returnPct.toFixed(2)}%
          </span>
        </div>
      </div>

      {/* Metrics Grid */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-2xl bg-card/50 p-3.5">
          <p className="text-[9px] text-muted-foreground/50 uppercase">P&L</p>
          <p className={`font-mono text-base font-bold ${totalPnl >= 0 ? 'text-gain' : 'text-loss'}`}>
            {totalPnl >= 0 ? '+' : ''}{formatCompact(Math.abs(totalPnl))}
          </p>
        </div>
        <div className="rounded-2xl bg-card/50 p-3.5">
          <p className="text-[9px] text-muted-foreground/50 uppercase">Unrealized</p>
          <p className={`font-mono text-base font-bold ${unrealizedPnl >= 0 ? 'text-gain' : 'text-loss'}`}>
            {unrealizedPnl >= 0 ? '+' : ''}{formatCompact(Math.abs(unrealizedPnl))}
          </p>
        </div>
        <div className="rounded-2xl bg-card/50 p-3.5">
          <p className="text-[9px] text-muted-foreground/50 uppercase">Cash</p>
          <p className="font-mono text-base font-bold text-foreground">{formatCompact(balance)}</p>
        </div>
      </div>
    </div>
  );
}

export default function CryptoPage() {
  const { loadExchangeRate, loadFromDB, positions, trades } = useCryptoStore();
  const isMobile = useIsMobile();
  const isLandscape = useIsLandscape();
  const [showSidePanel, setShowSidePanel] = useState(true);

  useEffect(() => {
    loadExchangeRate();
    loadFromDB();
    // Lock portrait on Android for dashboard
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

  // Mobile landscape: no chart here, use Charts page
  if (isMobile && isLandscape) {
    return (
      <div className="flex flex-col h-[100dvh] overflow-hidden safe-area-top">
        <div className="flex-1 flex gap-1 p-1 min-h-0 overflow-y-auto scrollbar-thin">
          <div className="flex-1 flex flex-col gap-1">
            <CryptoSummary />
            <CryptoTradePanel />
            <CryptoAISignals />
            <CollapsibleSection title="▼ Simulated Positions" count={positions.length} defaultOpen={false}>
              <CryptoPositions />
            </CollapsibleSection>
            <CollapsibleSection title="▶ Simulation History" count={trades.length} defaultOpen={false}>
              <CryptoTradeHistory />
            </CollapsibleSection>
          </div>
        </div>
      </div>
    );
  }

  // Mobile portrait: TopBar sticky, content scrolls
  if (isMobile) {
    return (
      <div className="flex flex-col h-[100dvh] overflow-hidden">
        <div className="flex-shrink-0 sticky top-0 z-30">
          <TopBar />
        </div>
        <div className="flex-1 overflow-y-auto scrollbar-thin pb-20">
          <div className="p-2 space-y-2">
            <CryptoSummary />
            <CryptoTopMovers />
            <div className="h-[220px]">
              <CryptoChart minimal />
            </div>
            <CryptoTradePanel />
            <CryptoAISignals />
            <CollapsibleSection title="▼ Simulated Positions" count={positions.length} defaultOpen={true}>
              <CryptoPositions />
            </CollapsibleSection>
            <CollapsibleSection title="▶ Simulation History" count={trades.length} defaultOpen={false}>
              <CryptoTradeHistory />
            </CollapsibleSection>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen overflow-hidden">
      <TopBar />
      <div className="flex-1 flex flex-col gap-2 p-2 overflow-hidden">
        <CryptoSummary />
        <div className="flex-1 flex gap-2 min-h-0">
          <div className="flex-1 flex flex-col gap-2 min-w-0">
            <div className="flex-1 min-h-0">
              <CryptoChart minimal />
            </div>
            <div className="grid grid-cols-2 gap-2 flex-shrink-0" style={{ maxHeight: '180px' }}>
              <CryptoPositions />
              <CryptoTradeHistory />
            </div>
          </div>
          <div className="w-72 flex-shrink-0 flex flex-col gap-2 min-h-0 overflow-y-auto scrollbar-thin">
            <div className="flex-shrink-0">
              <CryptoTradePanel />
            </div>
            <div className="flex-shrink-0">
              <CryptoAISignals />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

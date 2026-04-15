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
import { ChevronDown, ChevronUp, FlaskConical, ArrowUpRight, ArrowDownRight } from 'lucide-react';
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
    <div className="space-y-2">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-1 py-2 active:opacity-70 transition-opacity"
      >
        <span className="text-[13px] font-semibold text-foreground/90">{title}</span>
        <div className="flex items-center gap-2">
          {count !== undefined && (
            <span className="text-[11px] text-muted-foreground/50 font-mono">{count}</span>
          )}
          {open ? <ChevronUp className="w-4 h-4 text-muted-foreground/40" /> : <ChevronDown className="w-4 h-4 text-muted-foreground/40" />}
        </div>
      </button>
      {open && <div className="space-y-2">{children}</div>}
    </div>
  );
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

      {/* Hero value */}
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

      {/* Metrics */}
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
      <div className="flex flex-col h-[100dvh] overflow-hidden safe-area-top bg-background">
        <div className="flex-1 flex gap-3 p-3 min-h-0 overflow-y-auto scrollbar-thin">
          <div className="flex-1 flex flex-col gap-4 min-h-0">
            <CryptoSummary />
            <CryptoTradePanel />
            <CryptoAISignals />
            <CollapsibleSection title="Positions" count={positions.length} defaultOpen={false}>
              <CryptoPositions />
            </CollapsibleSection>
            <CollapsibleSection title="History" count={trades.length} defaultOpen={false}>
              <CryptoTradeHistory />
            </CollapsibleSection>
          </div>
        </div>
      </div>
    );
  }

  // Mobile portrait: Clean hierarchy layout
  if (isMobile) {
    return (
      <div className="flex flex-col h-[100dvh] overflow-hidden bg-background">
        <div className="flex-shrink-0 sticky top-0 z-30">
          <TopBar />
        </div>
        <div className="flex-1 overflow-y-auto scrollbar-thin pb-24">
          <div className="p-4 space-y-5">
            <CryptoSummary />
            <CryptoTopMovers />
            <div className="h-[220px]">
              <CryptoChart minimal />
            </div>
            <CryptoTradePanel />
            <CryptoAISignals />
            
            <CollapsibleSection title="Positions" count={positions.length} defaultOpen={true}>
              <CryptoPositions />
            </CollapsibleSection>
            
            <CollapsibleSection title="History" count={trades.length} defaultOpen={false}>
              <CryptoTradeHistory />
            </CollapsibleSection>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-background">
      <TopBar />
      <div className="flex-1 flex flex-col gap-4 p-4 overflow-hidden">
        <CryptoSummary />
        <div className="flex-1 flex gap-3 min-h-0">
          <div className="flex-1 flex flex-col gap-3 min-w-0">
            <div className="flex-1 min-h-0">
              <CryptoChart minimal />
            </div>
            <div className="grid grid-cols-2 gap-3 flex-shrink-0" style={{ maxHeight: '240px' }}>
              <CryptoPositions />
              <CryptoTradeHistory />
            </div>
          </div>
          <div className="w-72 flex-shrink-0 flex flex-col gap-3 min-h-0 overflow-y-auto scrollbar-thin">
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

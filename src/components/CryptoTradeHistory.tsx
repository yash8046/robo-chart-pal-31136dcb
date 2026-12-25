import { changeTone, signed } from '@/lib/change';
import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useCryptoStore, CRYPTO_PAIRS } from '@/stores/cryptoStore';
import { supabase } from '@/integrations/supabase/client';
import { formatINR } from '@/lib/exchangeRate';
import { FlaskConical, Download, Check, ChevronRight, Lock } from 'lucide-react';
import { exportTradesToCSV } from '@/lib/csvExport';
import { useSubscription, PLAN_LIMITS } from '@/hooks/useSubscription';
import { Link, useNavigate } from 'react-router-dom';
import { useGamificationContext } from '@/contexts/GamificationContext';
import CryptoLogo from '@/components/CryptoLogo';

export default function CryptoTradeHistory() {
  const { trades, loadFromDB } = useCryptoStore(useShallow((s) => ({ trades: s.trades, loadFromDB: s.loadFromDB })));
  const navigate = useNavigate();
  const [saved, setSaved] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const { plan } = useSubscription();
  const { trackFeatureUse } = useGamificationContext();
  const hasFullHistory = PLAN_LIMITS[plan].fullHistory;

  useEffect(() => {
    const channel = supabase
      .channel('crypto-paper-trades-refresh')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'paper_trades', filter: 'market=eq.crypto' }, () => {
        loadFromDB();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'paper_positions', filter: 'market=eq.crypto' }, () => {
        loadFromDB();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadFromDB]);

  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
  const filteredTrades = hasFullHistory ? trades : trades.filter(t => new Date(t.timestamp) >= sevenDaysAgo);
  const lockedTrades = hasFullHistory ? [] : trades.filter(t => new Date(t.timestamp) < sevenDaysAgo);
  const hiddenCount = lockedTrades.length;

  const handleExport = async () => {
    try {
        const mapped = filteredTrades.map(t => ({
        id: t.id, symbol: t.pair, side: t.side, price: t.price,
        quantity: t.quantity, total: t.total, timestamp: t.timestamp, pnl: t.pnl,
      }));
        const uri = await exportTradesToCSV(mapped, hasFullHistory ? 'crypto_trade_history.csv' : 'crypto_trade_history_visible.csv');
      trackFeatureUse('export_uses').catch(() => {});
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
      if (uri) {
        const { toast } = await import('sonner');
        toast.success('CSV saved to Documents folder', { duration: 3000 });
      }
    } catch (err) {
      const { toast } = await import('sonner');
      toast.error('Export failed: ' + (err as Error).message);
    }
  };

  const visible = showAll ? filteredTrades : filteredTrades.slice(0, 8);

  return (
    <div className="space-y-2">
      {/* Header */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5">
          <FlaskConical className="w-3 h-3 text-warning/60" />
          <span className="text-[11px] text-muted-foreground/70 font-semibold uppercase tracking-wider">Trade History</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-muted-foreground/40 font-mono">{filteredTrades.length} trades</span>
          {trades.length > 0 && (
            <button aria-label="Export trades" onClick={handleExport}
              className="flex items-center gap-1 px-2 py-1 text-[10px] rounded-lg bg-card/40 text-muted-foreground/50 hover:text-foreground/70 active:scale-95 transition-all duration-150">
              {saved ? <Check className="w-3 h-3 text-gain" /> : <Download className="w-3 h-3" />}
            </button>
          )}
        </div>
      </div>

      {trades.length === 0 ? (
        <div className="rounded-2xl bg-card/30 p-6 text-center">
          <p className="text-[12px] text-muted-foreground/40">No simulated trades yet</p>
        </div>
      ) : (
        <div className="rounded-2xl bg-card/40 overflow-hidden divide-y divide-border/15">
          {visible.map(trade => {
            const pair = CRYPTO_PAIRS.find(p => p.symbol === trade.pair);
            return (
              <div
                key={trade.id}
                role="button"
                tabIndex={0}
                onClick={() => navigate(`/crypto/${encodeURIComponent(trade.pair)}`, { state: { focus: 'fundamentals' } })}
                onKeyDown={(e) => e.key === 'Enter' && navigate(`/crypto/${encodeURIComponent(trade.pair)}`, { state: { focus: 'fundamentals' } })}
                className="flex items-center justify-between gap-3 px-4 py-3 active:bg-card/60 transition-colors duration-150 cursor-pointer"
              >
                <CryptoLogo baseAsset={trade.pair.replace(/USDT$/i, '')} size={32} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-[12px] font-semibold text-foreground/85">{pair?.label || trade.pair}</span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold uppercase tracking-wider ${
                      trade.side === 'buy' ? 'bg-gain/10 text-gain/80' : 'bg-loss/10 text-loss/80'
                    }`}>
                      {trade.side === 'buy' ? 'Buy' : 'Sell'}
                    </span>
                    {trade.mode === 'sip' && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full font-bold uppercase tracking-wider bg-primary/10 text-primary/80">
                        SIP
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-muted-foreground/30 mt-0.5 font-mono">
                    {new Date(trade.timestamp).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
                <div className="text-right ml-3">
                  <p className="text-[11px] font-mono text-foreground/60">{formatINR(trade.price)}</p>
                  {(trade as any).charges !== undefined && (trade as any).charges > 0 && (
                    <p className="text-[10px] font-mono text-muted-foreground/50">Fee {formatINR((trade as any).charges)}</p>
                  )}
                  {trade.pnl !== undefined && (
                    <p className={`text-[11px] font-mono font-semibold ${changeTone(trade.pnl)}`}>
                      {signed(trade.pnl, formatINR)}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {hiddenCount > 0 && (
        <div className="rounded-2xl bg-card/40 overflow-hidden divide-y divide-border/15 relative">
          {lockedTrades.slice(0, 3).map(trade => {
            const pair = CRYPTO_PAIRS.find(p => p.symbol === trade.pair);
            return (
              <div key={trade.id} className="flex items-center justify-between gap-3 px-4 py-3 select-none" aria-hidden>
                <div className="min-w-0 flex-1 blur-[5px] opacity-50">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[12px] font-semibold text-foreground/85">{pair?.label || trade.pair}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full font-bold uppercase tracking-wider bg-muted/40 text-muted-foreground/60">
                      {trade.side === 'buy' ? 'Buy' : 'Sell'}
                    </span>
                  </div>
                  <p className="text-[10px] text-muted-foreground/30 mt-0.5 font-mono">
                    {new Date(trade.timestamp).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
                <p className="text-[11px] font-mono text-foreground/60 blur-[5px] opacity-50">{formatINR(trade.price)}</p>
              </div>
            );
          })}
          <Link
            to="/credits"
            className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-background/40 backdrop-blur-[1px]"
          >
            <span className="flex items-center gap-1.5 text-[11px] font-bold text-warning">
              <Lock className="w-3.5 h-3.5" />
              {hiddenCount} older trades locked
            </span>
            <span className="text-[10px] text-muted-foreground/70">Upgrade to view full history</span>
          </Link>
        </div>
      )}

      {filteredTrades.length > 8 && (
        <button onClick={() => setShowAll(!showAll)}
          className="w-full py-2 text-[11px] text-primary/70 font-medium flex items-center justify-center gap-1 active:scale-[0.98]">
          {showAll ? 'Show Less' : `View All ${filteredTrades.length} Trades`}
          <ChevronRight className={`w-3 h-3 transition-transform duration-150 ${showAll ? 'rotate-90' : ''}`} />
        </button>
      )}
    </div>
  );
}
